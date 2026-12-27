import {
  invitationSchema,
  joinedSchema,
  type GuestJoin,
  type Invitation,
  type Joined,
} from '@zukumi/model';
import { request } from '../api/request';
import { forgetPictures } from '../api/routes';

/** The secret travels in the body, because addresses end up in logs. */
export function openInvitation(token: string): Promise<Invitation> {
  return request(invitationSchema, '/api/invitations', { method: 'POST', body: { token } });
}

export async function joinAsGuest(body: GuestJoin): Promise<Joined> {
  const joined = await request(joinedSchema, '/api/guest', { method: 'POST', body });
  forgetPictures();
  return joined;
}

/** For everyone the server already knows: accounts, and guests who come back. */
export function acceptInvitation(token: string): Promise<Joined> {
  return request(joinedSchema, '/api/invitations/accept', { method: 'POST', body: { token } });
}
