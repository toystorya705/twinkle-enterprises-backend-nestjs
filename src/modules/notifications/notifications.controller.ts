import { Body, Controller, Delete, Get, Headers, Param, Post, Req, Sse, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { NotificationsService, PushSubscriptionInput } from './notifications.service';

type AuthenticatedRequest = Request & { user: { sub: string; roles?: string[] } };

@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}
  @Get('push/public-key') publicKey() { return this.notifications.getPublicKey(); }
  @Post('push-subscriptions/public') subscribePublic(@Body() body: PushSubscriptionInput, @Headers('user-agent') userAgent?: string) { return this.notifications.subscribe({ ...body, audience: 'CUSTOMERS' }, undefined, userAgent); }
  @UseGuards(JwtAuthGuard)
  @Post('push-subscriptions') subscribe(@Body() body: PushSubscriptionInput, @Req() request: AuthenticatedRequest, @Headers('user-agent') userAgent?: string) { return this.notifications.subscribe(body, request.user.sub, userAgent); }
  @UseGuards(JwtAuthGuard)
  @Delete('push-subscriptions') unsubscribe(@Body() body: { endpoint: string }, @Req() request: AuthenticatedRequest) { return this.notifications.unsubscribe(body.endpoint, request.user.sub); }
  @UseGuards(JwtAuthGuard)
  @Get('customer') findCustomerNotifications(@Req() request: AuthenticatedRequest) {
    return this.notifications.findAllForAudience(request.user.sub, 'CUSTOMERS');
  }
  @UseGuards(JwtAuthGuard)
  @Get() findAll(@Req() request: AuthenticatedRequest) { return this.notifications.findAll(request.user.sub, request.user.roles ?? []); }
  @Sse('stream/public') streamPublic(@Req() request: Request) {
    request.setTimeout(0);
    request.res?.setTimeout(0);
    request.res?.setHeader('Cache-Control', 'no-cache, no-transform');
    request.res?.setHeader('X-Accel-Buffering', 'no');
    return this.notifications.stream('CUSTOMERS');
  }
  @UseGuards(JwtAuthGuard)
  @Sse('stream') stream(@Req() request: AuthenticatedRequest) {
    request.setTimeout(0);
    request.res?.setTimeout(0);
    request.res?.setHeader('Cache-Control', 'no-cache, no-transform');
    request.res?.setHeader('X-Accel-Buffering', 'no');
    return this.notifications.stream(this.notifications.audienceForRoles(request.user.roles ?? []), request.user.sub);
  }
  @UseGuards(JwtAuthGuard)
  @Sse('stream/customer') streamCustomer(@Req() request: AuthenticatedRequest) {
    request.setTimeout(0);
    request.res?.setTimeout(0);
    request.res?.setHeader('Cache-Control', 'no-cache, no-transform');
    request.res?.setHeader('X-Accel-Buffering', 'no');
    return this.notifications.stream('CUSTOMERS', request.user.sub);
  }
  @UseGuards(JwtAuthGuard)
  @Post(':id/read') markRead(@Param('id') id: string, @Req() request: AuthenticatedRequest) { return this.notifications.markRead(id, request.user.sub); }
}
