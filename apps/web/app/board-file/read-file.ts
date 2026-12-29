import {
  readBoardFile,
  type BoardObject,
  type FileImage,
  type Id,
  type ReadBoardFile,
} from '@zukumi/model';
import type { Given, Taken } from '../worker/protocol';

type Whole = Extract<ReadBoardFile, { ok: true }>;
type Refused = Extract<ReadBoardFile, { ok: false }>;

/** Everything in a file but its objects. */
export interface FileFrame extends Omit<Whole, 'objects' | 'images'> {
  readonly images: ReadonlyMap<Id, Blob>;
}

export interface ReadingJob {
  readonly takes: Blob;
  readonly takesItem: never;
  readonly gives: FileFrame | Refused;
  readonly givesItem: BoardObject;
}

/** Reads and checks a file as a whole, its pictures included. */
export async function readFile({ content }: Taken<ReadingJob>): Promise<Given<ReadingJob>> {
  const read = readBoardFile(parsed(await content.text()));
  if (!read.ok) return { content: read, items: [] };
  const { objects, images, ...frame } = read;
  const pictures = [...images].map(([id, image]) => [id, toBlob(image)] as const);
  return { content: { ...frame, images: new Map(pictures) }, items: objects };
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Not a board file, like anything else the schema refuses.
    return undefined;
  }
}

function toBlob({ type, data }: FileImage): Blob {
  const text = atob(data);
  return new Blob([Uint8Array.from(text, (character) => character.charCodeAt(0))], { type });
}
