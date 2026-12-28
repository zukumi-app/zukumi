import type { Id, Right } from '@zukumi/model';
import {
  accessListSchema,
  accessRequestsSchema,
  invitedPersonSchema,
  type AccessAnswer,
  type AccessChange,
  type AccessInvitation,
  type AccessList,
  type AccessReason,
  type AccessRequests,
  type InvitedPerson,
} from '@zukumi/model/service';
import { command, request } from '../api/request';

export function loadAccess(board: Id): Promise<AccessList> {
  return request(accessListSchema, `/api/boards/${board}/access`);
}

/** What every member of the team may do on the board. */
export function changeMemberDefault(board: Id, memberDefault: Right): Promise<void> {
  const body = { memberDefault };
  return command(`/api/boards/${board}/access`, { method: 'PATCH', body, outlivesPage: true });
}

export async function loadAccessRequests(board: Id): Promise<AccessRequests['requests']> {
  return (await request(accessRequestsSchema, `/api/boards/${board}/access-requests`)).requests;
}

export function answerRequest(id: Id, right: AccessAnswer['right']): Promise<void> {
  const path = `/api/access-requests/${id}/answer`;
  return command(path, { method: 'POST', body: { right }, outlivesPage: true });
}

export function askForAccess(board: Id): Promise<void> {
  return command('/api/access-requests', { method: 'POST', body: { board } });
}

export function giveReason(board: Id, reason: AccessReason): Promise<void> {
  return command(`/api/boards/${board}/reason`, { method: 'POST', body: { reason } });
}

export function giveAccess(board: Id, person: Id, right: AccessChange['right']): Promise<void> {
  const path = `/api/boards/${board}/access/${person}`;
  return command(path, { method: 'PUT', body: { right }, outlivesPage: true });
}

/** For somebody new. Never takes a right away and lifts no ban, so the answer may differ. */
export function inviteToBoard(board: Id, body: AccessInvitation): Promise<InvitedPerson> {
  const path = `/api/boards/${board}/invitations`;
  return request(invitedPersonSchema, path, { method: 'POST', body, outlivesPage: true });
}

export function removeAccess(board: Id, person: Id): Promise<void> {
  const path = `/api/boards/${board}/access/${person}`;
  return command(path, { method: 'DELETE', outlivesPage: true });
}
