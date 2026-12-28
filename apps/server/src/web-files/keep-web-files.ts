import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';

/** An open tab of an older version loads parts of it later on. */
const retentionMs = 30 * 24 * 60 * 60 * 1000;
/** Names of files that carry a checksum, so the same name always means the same content. */
const hashedFiles = '_nuxt';
/** The only file there that changes without getting another name. */
const latestBuild = join('builds', 'latest.json');
const listName = 'current.json';
const listSchema = z.array(z.string());

export interface KeptWebFiles {
  readonly added: number;
  readonly removed: number;
}

/**
 * Adds the files of this version to a directory that outlives it. Files of older versions go when no
 * version has used them for 30 days. The time of a file says when it was replaced.
 */
export async function keepWebFiles(
  webRoot: string,
  directory: string,
  now: Date,
): Promise<KeptWebFiles> {
  const source = join(webRoot, hashedFiles);
  const target = join(directory, hashedFiles);
  const current = new Set((await filesIn(source)).filter((name) => name !== latestBuild));
  const kept = new Set(await filesIn(target));

  const added = [...current].filter((name) => !kept.has(name));
  for (const name of added) await copyCompletely(join(source, name), join(target, name));

  // Without a readable list nobody knows which files were in use, so all of them stay for now.
  const previous = (await readList(directory))?.filter((name) => kept.has(name)) ?? [...kept];
  for (const name of previous) if (!current.has(name)) await utimes(join(target, name), now, now);

  let removed = 0;
  for (const name of kept) {
    if (current.has(name)) continue;
    const { mtimeMs } = await stat(join(target, name));
    if (now.getTime() - mtimeMs <= retentionMs) continue;
    await rm(join(target, name));
    removed += 1;
  }
  const list = join(directory, listName);
  await writeFile(`${list}.part`, JSON.stringify([...current]));
  await rename(`${list}.part`, list);
  return { added: added.length, removed };
}

/** Relative to the directory. Empty if there is none yet. */
async function filesIn(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, { recursive: true, withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map(({ parentPath, name }) => join(parentPath, name).slice(directory.length + 1));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

/** The instances already deliver from there, so nobody may see half a file. */
async function copyCompletely(from: string, to: string): Promise<void> {
  const unfinished = `${to}.part`;
  await mkdir(dirname(to), { recursive: true });
  await copyFile(from, unfinished);
  await rename(unfinished, to);
}

/** `null` if it is damaged, for example because an update was interrupted. */
async function readList(directory: string): Promise<string[] | null> {
  try {
    return listSchema.parse(JSON.parse(await readFile(join(directory, listName), 'utf8')));
  } catch (error) {
    if (isMissing(error)) return [];
    if (error instanceof SyntaxError || error instanceof z.ZodError) return null;
    throw error;
  }
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
