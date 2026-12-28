import type { Client } from './client.ts';
import { pictures } from './pictures.ts';
import { without } from '@zukumi/model';

export interface PlainAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

interface PlainRequest {
  readonly body?: string | Uint8Array<ArrayBuffer>;
  readonly headers: Readonly<Record<string, string>>;
}

/** In place of the number every request gets. */
const sameId = '00000000-0000-0000-0000-000000000000';

/** The answer without what differs with every request. */
export async function plainAnswer(
  client: Client,
  method: string,
  path: string,
  { body, headers }: PlainRequest,
): Promise<PlainAnswer> {
  const answer = await fetch(new URL(path, client.url), {
    method,
    headers: { origin: new URL(client.url).origin, cookie: client.cookie, ...headers },
    ...(body !== undefined && { body }),
  });
  const requestId = answer.headers.get('x-request-id') ?? '';
  const others = without(Object.fromEntries(answer.headers), 'x-request-id', 'date');
  const text = await answer.text();
  return { status: answer.status, headers: others, body: text.replaceAll(requestId, sameId) };
}

export function sendPicture(client: Client, path: string): Promise<PlainAnswer> {
  return plainAnswer(client, 'PUT', path, {
    body: new Uint8Array(pictures.png),
    headers: { 'content-type': 'image/png' },
  });
}
