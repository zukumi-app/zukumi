import { randomUUID } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { access, copyFile, mkdir, open, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Readable } from 'node:stream';

/** Place for the pictures. Nobody from outside ever reaches it. */
export interface MediaStore {
  /** Afterwards the picture is there completely or not at all. */
  put: (key: string, bytes: Uint8Array) => Promise<void>;
  /** `null` if there is none. */
  get: (key: string) => Promise<Readable | null>;
  has: (key: string) => Promise<boolean>;
  /** Tells whether there is one under the first key. */
  copy: (from: string, to: string) => Promise<boolean>;
  delete: (key: string) => Promise<void>;
}

/** Keys are made of ids and checksums. Anything else could lead out of the directory. */
const keyPattern = /^[0-9a-f-]{1,64}\/[0-9a-f-]{1,64}$/;

/** Files in a directory that all instances share. */
export class DirectoryStore implements MediaStore {
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = directory;
  }

  /** Fails if the directory is missing or read-only. */
  async check(): Promise<void> {
    await access(this.directory, constants.R_OK | constants.W_OK);
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const path = this.pathOf(key);
    const unfinished = join(this.directory, `${randomUUID()}.part`);
    await mkdir(dirname(path), { recursive: true });
    try {
      const file = await open(unfinished, 'wx');
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(unfinished, path);
    } catch (error) {
      await rm(unfinished, { force: true });
      throw error;
    }
  }

  async get(key: string): Promise<Readable | null> {
    try {
      const file = await open(this.pathOf(key), 'r');
      return createReadStream('', { fd: file });
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async has(key: string): Promise<boolean> {
    try {
      await access(this.pathOf(key), constants.R_OK);
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  }

  async copy(from: string, to: string): Promise<boolean> {
    const path = this.pathOf(to);
    const unfinished = join(this.directory, `${randomUUID()}.part`);
    await mkdir(dirname(path), { recursive: true });
    try {
      await copyFile(this.pathOf(from), unfinished);
      await rename(unfinished, path);
      return true;
    } catch (error) {
      await rm(unfinished, { force: true });
      if (isMissing(error)) return false;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  private pathOf(key: string): string {
    if (!keyPattern.test(key)) throw new Error('Invalid key for a picture');
    return join(this.directory, key);
  }
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
