import type { z } from 'zod';
import { send, checked } from './request';

/** Names the version that is already known, so that the server can save itself the answer. */
export async function requestTagged<T>(
  schema: z.ZodType<T>,
  path: string,
  known: string | undefined,
): Promise<{ body: T; tag: string | null } | 'unchanged'> {
  const headers: Record<string, string> = known === undefined ? {} : { 'if-none-match': known };
  const response = await send(path, { headers });
  if (response.status === 304) return 'unchanged';
  return { body: await checked(schema, response), tag: response.headers.get('etag') };
}
