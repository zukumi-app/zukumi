import {
  limits,
  writeBoardFile,
  type Base64,
  type BoardObject,
  type FileImage,
  type Id,
  type Language,
} from '@zukumi/model';
import type { Given, Taken } from '../worker/protocol';

export interface WritingJob {
  readonly takes: {
    readonly name: string;
    readonly language: Language;
    readonly images: ReadonlyMap<Id, Blob>;
  };
  readonly takesItem: BoardObject;
  /** Too large if nobody could read it in again. */
  readonly gives: Blob | 'too_large';
  readonly givesItem: never;
}

/** Puts a board and its pictures into one file. */
export async function writeFile({
  content: { name, language, images },
  items: objects,
}: Taken<WritingJob>): Promise<Given<WritingJob>> {
  const written: Record<Id, FileImage> = {};
  // One after the other, so that a board full of pictures does not fill the memory twice.
  for (const [media, picture] of images) {
    const data = toBase64(new Uint8Array(await picture.arrayBuffer()));
    written[media] = { type: typeOf(picture), data };
  }
  const text = JSON.stringify(writeBoardFile({ name, language, objects, images: written }));
  const file = new Blob([text], { type: 'application/json' });
  return { content: file.size > limits.boardFileBytes ? 'too_large' : file, items: [] };
}

/** The server stores nothing but these types. */
const storedTypes = ['image/png', 'image/jpeg', 'image/webp'] as const;

function typeOf({ type }: Blob): FileImage['type'] {
  const known = storedTypes.find((each) => each === type);
  if (known === undefined) throw new Error(`No board has pictures of the type "${type}"`);
  return known;
}

const chunk = 0x80_00;

function toBase64(bytes: Uint8Array): Base64 {
  let text = '';
  for (let start = 0; start < bytes.length; start += chunk) {
    text += String.fromCharCode(...bytes.subarray(start, start + chunk));
  }
  return btoa(text);
}
