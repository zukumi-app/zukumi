import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import type { Client } from './client.ts';

export function pathOf(board: Id, id: string): string {
  return `/api/boards/${board}/media/${id}`;
}

/** Sends the picture as the browser of the person does. */
export async function upload(
  client: Client,
  board: Id,
  picture: Buffer,
  { id = randomUUID(), type = 'image/png' }: { readonly id?: Id; readonly type?: string } = {},
): Promise<{ id: Id; status: number; body: unknown }> {
  const response = await fetch(client.url + pathOf(board, id), {
    method: 'PUT',
    headers: { cookie: client.cookie, origin: client.url, 'content-type': type },
    body: new Uint8Array(picture),
  });
  return { id, status: response.status, body: await response.json() };
}

export async function show(
  client: Client,
  board: Id,
  id: string,
  headers: Record<string, string> = {},
): Promise<{ response: Response; bytes: Buffer }> {
  const response = await fetch(client.url + pathOf(board, id), {
    headers: { cookie: client.cookie, ...headers },
  });
  return { response, bytes: Buffer.from(await response.arrayBuffer()) };
}
