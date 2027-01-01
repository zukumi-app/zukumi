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
  type EntrySeen,
  type InvitedPerson,
  type MemberDefaultSeen,
} from '@zukumi/model/service';
import { command, request } from '../api/request';

export function loadAccess(board: Id): Promise<AccessList> {
  return request(accessListSchema, `/api/boards/${board}/access`);
}

/** What every member of the team may do on the board. */
export function changeMemberDefault(
  board: Id,
  memberDefault: Right,
  seen: MemberDefaultSeen,
): Promise<void> {
  const path = `/api/boards/${board}/access?${new URLSearchParams(seen).toString()}`;
  return command(path, { method: 'PATCH', body: { memberDefault }, outlivesPage: true });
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

/** `null` removes the entry. Refused if there is another one by now than the person saw. */
export function changeEntry(
  board: Id,
  person: Id,
  right: AccessChange['right'] | null,
  seen: Required<EntrySeen>,
): Promise<void> {
  const path = `/api/boards/${board}/access/${person}?${new URLSearchParams(seen).toString()}`;
  return right === null
    ? command(path, { method: 'DELETE', outlivesPage: true })
    : command(path, { method: 'PUT', body: { right }, outlivesPage: true });
}

/** For somebody new. Never takes a right away and lifts no ban, so the answer may differ. */
export function inviteToBoard(board: Id, body: AccessInvitation): Promise<InvitedPerson> {
  const path = `/api/boards/${board}/invitations`;
  return request(invitedPersonSchema, path, { method: 'POST', body, outlivesPage: true });
}
