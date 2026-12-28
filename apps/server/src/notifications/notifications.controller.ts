import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import {
  notificationsReadSchema,
  type NotificationPage,
  type NotificationsRead,
  type Unread,
} from '@zukumi/model/service';
import { cursorSchema } from '../http/cursor.ts';
import { SchemaPipe } from '../http/schema.pipe.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import type { Session } from '../identity/sessions.ts';
import { Notifications } from './notifications.ts';
import { Inject } from '../inject.ts';

@Controller('api/me/notifications')
@UseGuards(SessionGuard)
export class NotificationsController {
  private readonly notifications: Notifications;

  constructor(@Inject(Notifications) notifications: Notifications) {
    this.notifications = notifications;
  }

  @Get()
  list(
    @CurrentSession() { person }: Session,
    @Query('cursor', new SchemaPipe(cursorSchema)) cursor: string | undefined,
  ): Promise<NotificationPage> {
    return this.notifications.list(person.id, cursor);
  }

  /** Small, because the overview asks for it every minute. */
  @Get('unread')
  async unread(@CurrentSession() { person }: Session): Promise<Unread> {
    return { unread: await this.notifications.unreadOf(person.id) };
  }

  @Put('read')
  async markAsRead(
    @CurrentSession() { person }: Session,
    @Body(new SchemaPipe(notificationsReadSchema)) which: NotificationsRead,
  ): Promise<Unread> {
    return { unread: await this.notifications.markAsRead(person.id, which) };
  }
}
