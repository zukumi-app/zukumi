import type { Id } from '@zukumi/model';
import {
  createdLinkSchema,
  type CreatedLink,
  type LinkRight,
  type Problem,
  problemSchema,
} from '@zukumi/model/service';
import { Client, type Answer } from './client.ts';

export const dayMs = 24 * 60 * 60 * 1000;

let visitors = 0;

/** A new address for every visitor, because the server limits the visits of each. */
export function fromNewAddress(): Record<string, string> {
  visitors += 1;
  return { 'x-forwarded-for': `10.0.${String(visitors >> 8)}.${String(visitors & 255)}` };
}

export function inTime(milliseconds: number): string {
  return new Date(Date.now() + milliseconds).toISOString();
}

export async function createLink(
  owner: Client,
  board: Id,
  right: LinkRight = 'edit',
  expiresAt = inTime(7 * dayMs),
): Promise<CreatedLink> {
  const { body } = await owner.request('POST', `/api/boards/${board}/links`, {
    body: { right, expiresAt },
  });
  return createdLinkSchema.parse(body);
}

export function join(client: Client, token: string, name = 'Robin'): Promise<Answer> {
  return client.request('POST', '/api/guest', {
    body: { token, name, language: 'de' },
    headers: fromNewAddress(),
  });
}

/** Browser of somebody without an account who has joined through the link. */
export async function joinedGuest(url: string, token: string, name?: string): Promise<Client> {
  const client = new Client(url);
  const { status } = await join(client, token, name);
  if (status !== 200) throw new Error(`Joining failed with ${String(status)}`);
  return client;
}

/** Opens the link in the browser of somebody with an account. */
export async function acceptLink(client: Client, token: string): Promise<void> {
  const { status } = await client.request('POST', '/api/invitations/accept', { body: { token } });
  if (status !== 200) throw new Error(`Accepting failed with ${String(status)}`);
}

export function codeOf({ body }: Answer): Problem['code'] {
  return problemSchema.parse(body).code;
}
