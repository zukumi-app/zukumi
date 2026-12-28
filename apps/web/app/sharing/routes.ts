import type { Id } from '@zukumi/model';
import {
  boardSharingSchema,
  createdLinkSchema,
  type BoardSharing,
  type CreatedLink,
  type ShareLinkCreate,
} from '@zukumi/model/service';
import { command, request } from '../api/request';

export function loadSharing(board: Id): Promise<BoardSharing> {
  return request(boardSharingSchema, `/api/boards/${board}/links`);
}

export function createLink(board: Id, body: ShareLinkCreate): Promise<CreatedLink> {
  return request(createdLinkSchema, `/api/boards/${board}/links`, { method: 'POST', body });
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
