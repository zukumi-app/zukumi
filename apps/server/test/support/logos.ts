import type { Id } from '@zukumi/model';
import type { Client } from './client.ts';
import { pictures } from './pictures.ts';

/** Sends a picture as the logo of a team. */
export async function putLogo(
  client: Client,
  team: Id,
  picture: Buffer = pictures.png,
  type = 'image/png',
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(new URL(`/api/teams/${team}/logo`, client.url), {
    method: 'PUT',
    headers: {
      cookie: client.cookie,
      origin: new URL(client.url).origin,
      'content-type': type,
    },
    body: new Uint8Array(picture),
  });
  return { status: response.status, body: await response.json() };
}
