import {
  notificationPageSchema,
  unreadSchema,
  type NotificationPage,
  type NotificationsRead,
} from '@zukumi/model/service';
import { request } from '../api/request';

const root = '/api/me/notifications';

/** Newest first. */
export function loadNotifications(cursor: string | null): Promise<NotificationPage> {
  const query = cursor === null ? '' : `?${new URLSearchParams({ cursor }).toString()}`;
  return request(notificationPageSchema, `${root}${query}`);
}

export async function loadUnread(): Promise<number> {
  return (await request(unreadSchema, `${root}/unread`)).unread;
}

/** Answers with the number of those that are left. */
export async function markAsRead(body: NotificationsRead): Promise<number> {
  return (await request(unreadSchema, `${root}/read`, { method: 'PUT', body })).unread;
}
