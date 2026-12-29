import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const algorithm = 'aes-256-gcm';
const nonceBytes = 12;
const tagBytes = 16;
/** Filled up to a multiple of it, so that the length tells little about the text. */
const blockBytes = 256;

/** Encrypts a text for one owner, so it cannot be read in the row of another one. */
export function sealText(key: Buffer, owner: string, text: string): Buffer {
  const content = Buffer.from(text);
  const filled = Buffer.alloc(Math.ceil(content.length / blockBytes) * blockBytes, ' ');
  content.copy(filled);
  const nonce = randomBytes(nonceBytes);
  const cipher = createCipheriv(algorithm, key, nonce, { authTagLength: tagBytes });
  cipher.setAAD(Buffer.from(owner));
  return Buffer.concat([nonce, cipher.update(filled), cipher.final(), cipher.getAuthTag()]);
}

/** The text with the spaces it was filled up with, or `null` with another key or owner. */
export function openSealed(key: Buffer, owner: string, sealed: Buffer): string | null {
  try {
    const decipher = createDecipheriv(algorithm, key, sealed.subarray(0, nonceBytes), {
      authTagLength: tagBytes,
    });
    decipher.setAAD(Buffer.from(owner));
    decipher.setAuthTag(sealed.subarray(-tagBytes));
    return Buffer.concat([
      decipher.update(sealed.subarray(nonceBytes, -tagBytes)),
      decipher.final(),
    ]).toString();
  } catch {
    return null;
  }
}
