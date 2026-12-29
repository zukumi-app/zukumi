import type { BoardObject, Id } from '@zukumi/model';
import type { Given, Taken } from '../worker/protocol';
import { readClip, type Clip } from './board-clip';

export interface ClipJob {
  readonly takes: string;
  readonly takesItem: never;
  /** Where the objects come from, null if it is not a clip. */
  readonly gives: Id | null;
  readonly givesItem: BoardObject;
}

export function readClipFor({ content }: Taken<ClipJob>): Given<ClipJob> {
  const clip = readClip(content);
  return { content: clip?.board ?? null, items: clip?.objects ?? [] };
}

/** The same as reading it on the page, while the page goes on. */
export async function readLargeClip(html: string): Promise<Clip | null> {
  const { runFileJob } = await import('../worker/run-file-job');
  const { content: board, items: objects } = await runFileJob('readClip', {
    content: html,
    items: [],
  });
  return board === null ? null : { board, objects };
}
