import { Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import webpush from 'web-push';
import { Observable } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { hasAdminRole } from '../../common/utils/role.utils';

const SUBSCRIPTION_TTL_DAYS = 90;
const CUSTOMER_AUDIENCE = 'CUSTOMERS';
const ADMIN_AUDIENCE = 'ADMINS';

type LiveNotification = {
  id: string;
  title: string;
  body: string;
  type: string | null;
  data: Record<string, unknown>;
};

type LiveSubscriber = {
  audience: NotificationAudience;
  userId?: string;
  next: (event: { type?: string; data: unknown }) => void;
};

export type NotificationAudience = typeof CUSTOMER_AUDIENCE | typeof ADMIN_AUDIENCE;
export type PushSubscriptionInput = {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
  audience?: NotificationAudience;
};

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly pushEnabled: boolean;
  private readonly liveSubscribers = new Set<LiveSubscriber>();
  private reminderTimer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {
    const subject = this.config.get<string>('VAPID_SUBJECT') ?? process.env.VAPID_SUBJECT;
    const publicKey = this.config.get<string>('VAPID_PUBLIC_KEY') ?? process.env.VAPID_PUBLIC_KEY;
    const privateKey = this.config.get<string>('VAPID_PRIVATE_KEY') ?? process.env.VAPID_PRIVATE_KEY;
    this.pushEnabled = Boolean(subject && publicKey && privateKey);
    if (this.pushEnabled) webpush.setVapidDetails(subject!, publicKey!, privateKey!);
    else this.logger.warn('Web Push is disabled: VAPID keys are not configured.');
  }

  onModuleInit() {
    this.reminderTimer = setInterval(() => void this.sendUnreadReminders(), 15 * 60 * 1000);
  }

  onModuleDestroy() {
    if (this.reminderTimer) clearInterval(this.reminderTimer);
  }

  getPublicKey() {
    const publicKey = this.config.get<string>('VAPID_PUBLIC_KEY') ?? process.env.VAPID_PUBLIC_KEY;
    if (!publicKey) throw new ServiceUnavailableException('Push notifications are not configured');
    return { publicKey };
  }

  async subscribe(input: PushSubscriptionInput, userId?: string, userAgent?: string) {
    const audience: NotificationAudience = input.audience === ADMIN_AUDIENCE ? ADMIN_AUDIENCE : CUSTOMER_AUDIENCE;
    const expiresAt = input.expirationTime
      ? new Date(input.expirationTime)
      : new Date(Date.now() + SUBSCRIPTION_TTL_DAYS * 24 * 60 * 60 * 1000);
    return this.prisma.pushSubscription.upsert({
      where: { endpoint_audience: { endpoint: input.endpoint, audience } },
      create: { id: randomUUID(), endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, userId: userId ?? null, audience, userAgent: userAgent ?? null, expiresAt, updatedAt: new Date() },
      update: { p256dh: input.keys.p256dh, auth: input.keys.auth, userId: userId ?? null, userAgent: userAgent ?? null, lastSeenAt: new Date(), expiresAt, updatedAt: new Date() },
      select: { id: true, endpoint: true, expiresAt: true },
    });
  }

  async unsubscribe(endpoint: string, userId?: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint, ...(userId ? { userId } : {}) } });
    return { removed: true };
  }

  async findAll(userId: string, roles: string[]) {
    const isAdmin = hasAdminRole(roles);
    return this.findAllForAudience(userId, isAdmin ? ADMIN_AUDIENCE : CUSTOMER_AUDIENCE);
  }

  async findAllForAudience(userId: string, audience: NotificationAudience) {
    return this.prisma.notification.findMany({
      where: { OR: [{ userId }, { userId: null, audience }], AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }] },
      orderBy: { createdAt: 'desc' }, take: 50,
    });
  }

  async markRead(id: string, userId: string) {
    return this.prisma.notification.updateMany({ where: { id, OR: [{ userId }, { userId: null }] }, data: { read: true } });
  }

  async removeByEntity(entity: 'enquiry' | 'quotation', entityId: string) {
    const type = entity === 'enquiry' ? 'enquiry.created' : 'quotation.created';
    const field = entity === 'enquiry' ? 'enquiryId' : 'quotationId';
    return this.prisma.notification.deleteMany({
      where: { type, data: { path: [field], equals: entityId } },
    });
  }

  async create(input: { title: string; body: string; type: string; audience?: NotificationAudience; userId?: string; data?: Record<string, unknown> }) {
    const notification = await this.prisma.notification.create({
      data: { id: randomUUID(), title: input.title, body: input.body, type: input.type, audience: input.audience ?? ADMIN_AUDIENCE, userId: input.userId ?? null, data: input.data as object | undefined, expiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000) },
    });
    const audience = input.audience ?? ADMIN_AUDIENCE;
    const payload = { id: notification.id, title: notification.title, body: notification.body, type: notification.type, data: input.data ?? {} } satisfies LiveNotification;
    this.publishLive(audience, input.userId, payload);
    await this.sendToAudience(audience, input.userId, payload);
    return notification;
  }

  async notifyAdmins(input: Omit<Parameters<NotificationsService['create']>[0], 'audience' | 'userId'>) { return this.create({ ...input, audience: ADMIN_AUDIENCE }); }
  async notifyCustomers(input: Omit<Parameters<NotificationsService['create']>[0], 'audience' | 'userId'>) { return this.create({ ...input, audience: CUSTOMER_AUDIENCE }); }

  async notifyUserByEmail(email: string | null | undefined, input: Omit<Parameters<NotificationsService['create']>[0], 'audience' | 'userId'>) {
    if (!email) return null;
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase().trim() }, select: { id: true } });
    return user ? this.create({ ...input, userId: user.id, audience: CUSTOMER_AUDIENCE }) : null;
  }

  audienceForRoles(roles: string[]): NotificationAudience {
    return hasAdminRole(roles) ? ADMIN_AUDIENCE : CUSTOMER_AUDIENCE;
  }

  stream(audience: NotificationAudience, userId?: string): Observable<{ type?: string; data: unknown }> {
    return new Observable((subscriber) => {
      const liveSubscriber: LiveSubscriber = {
        audience,
        userId,
        next: (event) => subscriber.next(event),
      };
      this.liveSubscribers.add(liveSubscriber);
      subscriber.next({ type: 'ready', data: { connected: true, audience } });
      const heartbeat = setInterval(() => subscriber.next({ type: 'heartbeat', data: { timestamp: new Date().toISOString() } }), 15_000);
      return () => {
        clearInterval(heartbeat);
        this.liveSubscribers.delete(liveSubscriber);
      };
    });
  }

  private publishLive(audience: NotificationAudience, userId: string | undefined, payload: LiveNotification) {
    for (const subscriber of this.liveSubscribers) {
      const matchesUser = userId ? subscriber.userId === userId : subscriber.audience === audience;
      if (matchesUser) subscriber.next({ type: 'notification', data: payload });
    }
  }

  private async sendToAudience(audience: NotificationAudience, userId: string | undefined, payload: Record<string, unknown>) {
    if (!this.pushEnabled) return;
    const targets = await this.prisma.pushSubscription.findMany({
      where: { expiresAt: { gt: new Date() }, audience, ...(userId ? { userId } : {}) },
    });
    await Promise.all(targets.map(async (subscription) => {
      try {
        await webpush.sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, JSON.stringify(payload));
        await this.prisma.pushSubscription.update({ where: { id: subscription.id }, data: { lastSeenAt: new Date() } });
      } catch (error) {
        const statusCode = (error as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) await this.prisma.pushSubscription.delete({ where: { id: subscription.id } }).catch(() => undefined);
        else this.logger.warn(`Push delivery failed for subscription ${subscription.id}: ${(error as Error).message}`);
      }
    }));
  }

  private async sendUnreadReminders() {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const notifications = await this.prisma.notification.findMany({
      where: { read: false, createdAt: { lte: cutoff }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      take: 100,
    });

    for (const notification of notifications) {
      const data = notification.data && typeof notification.data === 'object' && !Array.isArray(notification.data)
        ? notification.data as Record<string, unknown>
        : {};
      if (data.reminderSentAt) continue;

      const audience = notification.audience === CUSTOMER_AUDIENCE ? CUSTOMER_AUDIENCE : ADMIN_AUDIENCE;
      const payload = {
        id: notification.id,
        title: `Reminder: ${notification.title}`,
        body: notification.body,
        type: `${notification.type ?? 'notification'}.reminder`,
        data,
      };
      this.publishLive(audience, notification.userId ?? undefined, payload);
      await this.sendToAudience(audience, notification.userId ?? undefined, payload);
      await this.prisma.notification.update({
        where: { id: notification.id },
        data: { data: { ...data, reminderSentAt: new Date().toISOString() } },
      });
    }
  }
}
