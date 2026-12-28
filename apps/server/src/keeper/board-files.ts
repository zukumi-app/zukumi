import { constants } from 'node:fs';
import { access, link, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { idSchema, type Id } from '@zukumi/model';

/** Between storing a file and adding its picture to the board there are seconds at most. */
const freshForMs = 60 * 60_000;
const namePattern = /^[0-9a-f]{64}$/;
const putAside = '.gone';

/** The pictures of the boards. Every board has a directory of its own, named after its id. */
export class BoardFiles {
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = directory;
  }

  /** Fails if the directory is missing or read-only. */
  async check(): Promise<void> {
    await access(this.directory, constants.R_OK | constants.W_OK);
  }

  /** Can be repeated. Anything but an id could lead out of the directory. */
  async erase(board: Id): Promise<void> {
    await rm(join(this.directory, idSchema.parse(board)), { recursive: true, force: true });
  }

  /** Boards that have or had files. */
  async boards(): Promise<Id[]> {
    const names = await readdir(this.directory);
    return names.filter((name) => idSchema.safeParse(name).success);
  }

  /**
   * Names of all files of the board, each the checksum of its picture. First brings back what an
   * interruption has left aside, because its picture may still need it. A file that has been stored
   * again since then stays as it is.
   */
  async namesOn(board: Id): Promise<string[]> {
    const directory = join(this.directory, idSchema.parse(board));
    const names = await readdir(directory).catch((error: unknown) => {
      if (hasCode(error, 'ENOENT')) return [];
      throw error;
    });
    const aside = names.filter((name) => name.endsWith(putAside));
    for (const name of aside) {
      const path = join(directory, name.slice(0, -putAside.length));
      // Unlike renaming, this never replaces a file that is there.
      await link(join(directory, name), path).catch((error: unknown) => {
        if (!hasCode(error, 'EEXIST')) throw error;
      });
      await rm(join(directory, name));
    }
    const found = new Set(
      names.map((name) => (name.endsWith(putAside) ? name.slice(0, -putAside.length) : name)),
    );
    return [...found].filter((name) => namePattern.test(name));
  }

  /**
   * Deletes a single file, unless it is new. Somebody may store the same picture again at this moment,
   * so the file is first put aside, where nobody can replace it. Tells whether it is gone.
   */
  async discard(board: Id, name: string, now: Date): Promise<boolean> {
    if (!namePattern.test(name)) throw new Error('Invalid name for a picture');
    const path = join(this.directory, idSchema.parse(board), name);
    const isFresh = async (place: string) =>
      now.getTime() - (await stat(place)).mtimeMs < freshForMs;
    if (await isFresh(path)) return false;
    const aside = `${path}${putAside}`;
    await rename(path, aside);
    // Written again in between.
    if (await isFresh(aside)) {
      await rename(aside, path);
      return false;
    }
    await rm(aside);
    return true;
  }
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}
