import type { Id } from '@zukumi/model';
import {
  boardSharingSchema,
  createdLinkSchema,
  type BoardSharing,
  type CreatedLink,
  type ShareLinkWish,
} from '@zukumi/model/service';
import { command, request } from '../api/request';

/** The limit in days is the real one, also where the server names it apart for old tabs. */
export async function loadSharing(board: Id): Promise<BoardSharing> {
  const sharing = await request(boardSharingSchema, `/api/boards/${board}/links`);
  const { right, days, longestDays = days } = sharing.limits;
  return { ...sharing, limits: { right, days: longestDays } };
}

export function createLink(board: Id, body: ShareLinkWish): Promise<CreatedLink> {
  return request(createdLinkSchema, `/api/boards/${board}/links`, { method: 'POST', body });
}

export function changeLink(board: Id, link: Id, body: ShareLinkWish): Promise<void> {
  return command(`/api/boards/${board}/links/${link}`, { method: 'PUT', body });
}

export function replaceLink(board: Id, link: Id): Promise<CreatedLink> {
  return request(createdLinkSchema, `/api/boards/${board}/links/${link}/replace`, {
    method: 'POST',
  });
}

export function revokeLink(board: Id, link: Id): Promise<void> {
  return command(`/api/boards/${board}/links/${link}`, { method: 'DELETE' });
}

export function removeGuest(board: Id, guest: Id): Promise<void> {
  return command(`/api/boards/${board}/guests/${guest}`, { method: 'DELETE' });
}
