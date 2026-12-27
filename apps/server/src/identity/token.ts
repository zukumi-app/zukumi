import { createHash, randomBytes } from 'node:crypto';

/** Secret for a cookie or a link. Nobody can guess it. */
export function createToken(): string {
  return randomBytes(32).toString('base64url');
}

/** The only form in which a secret is stored. */
export function hashOf(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}
