import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  type KeyObject,
} from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';
import { Writable } from 'node:stream';
import { finished, pipeline } from 'node:stream/promises';
import { z } from 'zod';

const magic = Buffer.from('ZKMB1\n');
const publicKeyBytes = 32;
const headerBytes = magic.length + publicKeyBytes;
const tagBytes = 16;
const algorithm = 'aes-256-gcm';
/** Every file has a key of its own, so the same start never repeats under one key. */
const start = Buffer.alloc(12);
/** The most that may be encrypted under one key and start is a little below 64 GiB. */
const largestFile = 60 * 1024 ** 3;

const jwkSchema = z.object({ x: z.string() });

export interface Written {
  readonly bytes: number;
  /** Of the encrypted file, so that a copy can be checked without the private key. */
  readonly sha256: string;
}

/** The file is damaged, was exchanged, or belongs to another key. */
export class UnreadableBackup extends Error {
  override readonly name = 'UnreadableBackup';
}

/**
 * Encrypts for the owner of the private key. The machine that writes a backup cannot read it again. The
 * name is part of what is checked, so that nobody can pass one file off as another.
 */
export async function encryptFile(
  source: string,
  target: string,
  recipient: KeyObject,
  name: string,
): Promise<Written> {
  const own = generateKeyPairSync('x25519');
  const shared = diffieHellman({ privateKey: own.privateKey, publicKey: recipient });
  const header = Buffer.concat([magic, rawKey(own.publicKey)]);
  const cipher = createCipheriv(algorithm, fileKey(shared, header, recipient), start);
  cipher.setAAD(associated(header, name));

  const unfinished = `${target}.part`;
  const file = await open(unfinished, 'w', 0o600);
  const hash = createHash('sha256');
  let bytes = 0;
  const append = async (chunk: Buffer): Promise<void> => {
    hash.update(chunk);
    bytes += chunk.length;
    if (bytes > largestFile) throw new Error('The file is too large to be encrypted');
    await file.appendFile(chunk);
  };
  try {
    await append(header);
    await pipeline(createReadStream(source), cipher, async (encrypted: AsyncIterable<Buffer>) => {
      for await (const chunk of encrypted) await append(chunk);
    });
    await append(cipher.getAuthTag());
    await file.sync();
    await file.close();
    await rename(unfinished, target);
  } catch (error) {
    await file.close();
    await rm(unfinished, { force: true });
    throw error;
  }
  return { bytes, sha256: hash.digest('hex') };
}

/** The target appears, or is replaced, only when the whole file has proved to be sound. */
export async function decryptFile(
  source: string,
  target: string,
  key: KeyObject,
  name: string,
): Promise<void> {
  const unfinished = `${target}.part`;
  const file = await open(unfinished, 'w', 0o600);
  try {
    await decryptTo(source, file.createWriteStream({ flush: true }), key, name);
    await rename(unfinished, target);
  } catch (error) {
    await file.close();
    await rm(unfinished, { force: true });
    throw error;
  }
}

/** Reads the whole file without keeping anything of it. Returns the checksum of what was encrypted. */
export async function checkFile(source: string, key: KeyObject, name: string): Promise<string> {
  const hash = createHash('sha256');
  const nowhere = new Writable({
    write: (chunk: Buffer, _encoding, done) => {
      hash.update(chunk);
      done();
    },
  });
  await decryptTo(source, nowhere, key, name);
  return hash.digest('hex');
}

async function decryptTo(
  source: string,
  target: Writable,
  key: KeyObject,
  name: string,
): Promise<void> {
  const { header, tag, end } = await readFrame(source);
  const sender = publicKeyFrom(header.subarray(magic.length));
  const shared = diffieHellman({ privateKey: key, publicKey: sender });
  const decipher = createDecipheriv(
    algorithm,
    fileKey(shared, header, createPublicKey(key)),
    start,
    { authTagLength: tagBytes },
  );
  decipher.setAAD(associated(header, name));
  decipher.setAuthTag(tag);
  try {
    // An empty range cannot be expressed, because the end is part of it.
    if (end > headerBytes) {
      const encrypted = createReadStream(source, { start: headerBytes, end: end - 1 });
      await pipeline(encrypted, decipher, target);
    } else {
      decipher.final();
      target.end();
      await finished(target);
    }
  } catch (error) {
    if (isSystemError(error)) throw error;
    throw new UnreadableBackup(`Cannot read ${name}`, { cause: error });
  }
}

async function readFrame(source: string) {
  const file = await open(source, 'r');
  try {
    const { size } = await file.stat();
    const header = Buffer.alloc(headerBytes);
    const tag = Buffer.alloc(tagBytes);
    if (size < headerBytes + tagBytes) throw new UnreadableBackup('The file is too short');
    await file.read(header, 0, headerBytes, 0);
    await file.read(tag, 0, tagBytes, size - tagBytes);
    if (!header.subarray(0, magic.length).equals(magic)) {
      throw new UnreadableBackup('The file is no part of a backup');
    }
    return { header, tag, end: size - tagBytes };
  } finally {
    await file.close();
  }
}

function fileKey(shared: Buffer, header: Buffer, recipient: KeyObject): Buffer {
  const salt = Buffer.concat([header, rawKey(recipient)]);
  return Buffer.from(hkdfSync('sha256', shared, salt, 'zukumi backup', 32));
}

function associated(header: Buffer, name: string): Buffer {
  return Buffer.concat([header, Buffer.from(name)]);
}

function rawKey(key: KeyObject): Buffer {
  return Buffer.from(jwkSchema.parse(key.export({ format: 'jwk' })).x, 'base64url');
}

function publicKeyFrom(raw: Buffer): KeyObject {
  const key = { kty: 'OKP', crv: 'X25519', x: raw.toString('base64url') };
  return createPublicKey({ key, format: 'jwk' });
}

function isSystemError(error: unknown): boolean {
  return error instanceof Error && 'syscall' in error;
}
