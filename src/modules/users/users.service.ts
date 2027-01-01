import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hash } from 'bcrypt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AuthTokenType } from '@prisma/client';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly config: ConfigService,
  ) {}

  findAll() {
    return this.prisma.user.findMany({
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        country: true,
        companyName: true,
        avatarUrl: true,
        roleId: true,
        addedById: true,
        isActive: true,
        createdAt: true,
        Role: true,
        User: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        UserRole: { include: { Role: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(dto: CreateUserDto) {
    if (!this.email.isConfigured()) {
      throw new ServiceUnavailableException('Email delivery is not configured. Add SMTP settings before creating invited users.');
    }

    const role = await this.prisma.role.upsert({
      where: { name: dto.role },
      update: {},
      create: {
        id: randomUUID(),
        name: dto.role,
        description: dto.role === 'admin' ? 'Administrator' : 'Staff',
      },
    });

    const invitationToken = randomBytes(32).toString('base64url');
    const user = await this.prisma.user.create({
      data: {
        id: randomUUID(),
        email: dto.email.toLowerCase().trim(),
        name: dto.name,
        // Until the invite is accepted, the random hash prevents password login.
        passwordHash: await hash(dto.password ?? randomBytes(32).toString('base64url'), 12),
        roleId: role.id,
        emailVerifiedAt: null,
        updatedAt: new Date(),
        UserRole: {
          create: {
            roleId: role.id,
          },
        },
      },
      include: { Role: true, UserRole: { include: { Role: true } } },
    });

    await this.prisma.authToken.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        type: AuthTokenType.PASSWORD_RESET,
        tokenHash: createHash('sha256').update(invitationToken).digest('hex'),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });

    const setupUrl = `${this.config.get<string>('frontend.baseUrl')}/admin/reset-password?token=${encodeURIComponent(invitationToken)}`;
    await this.email.sendUserInvitation(user.email, user.name ?? dto.email, dto.role, setupUrl);

    const { passwordHash: _passwordHash, ...safeUser } = user;
    return { ...safeUser, invitationSent: true };
  }
}
