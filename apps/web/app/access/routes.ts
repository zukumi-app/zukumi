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
  type Id,
  type InvitedPerson,
  type Right,
} from '@zukumi/model';
import { command, request } from '../api/request';

export function loadAccess(board: Id): Promise<AccessList> {
  return request(accessListSchema, `/api/boards/${board}/access`);
}

/** What every member of the team may do on the board. */
export function changeMemberDefault(board: Id, memberDefault: Right): Promise<void> {
  return command(`/api/boards/${board}/access`, { method: 'PATCH', body: { memberDefault } });
}

export async function loadAccessRequests(board: Id): Promise<AccessRequests['requests']> {
  return (await request(accessRequestsSchema, `/api/boards/${board}/access-requests`)).requests;
}

export function answerRequest(id: Id, right: AccessAnswer['right']): Promise<void> {
  return command(`/api/access-requests/${id}/answer`, { method: 'POST', body: { right } });
}

export function askForAccess(board: Id): Promise<void> {
  return command('/api/access-requests', { method: 'POST', body: { board } });
}

export function giveReason(board: Id, reason: AccessReason): Promise<void> {
  return command(`/api/boards/${board}/reason`, { method: 'POST', body: { reason } });
}

export function giveAccess(board: Id, person: Id, right: AccessChange['right']): Promise<void> {
  return command(`/api/boards/${board}/access/${person}`, { method: 'PUT', body: { right } });
}

/** For somebody new. Never takes a right away and lifts no ban, so the answer may differ. */
export function inviteToBoard(board: Id, body: AccessInvitation): Promise<InvitedPerson> {
  return request(invitedPersonSchema, `/api/boards/${board}/invitations`, { method: 'POST', body });
}

export function removeAccess(board: Id, person: Id): Promise<void> {
  return command(`/api/boards/${board}/access/${person}`, { method: 'DELETE' });
}
