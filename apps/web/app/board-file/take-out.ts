import {
  fitsBoardFile,
  limits,
  writeBoardFile,
  type Base64,
  type BoardObject,
  type FileImage,
  type Id,
} from '@zukumi/model';
import type { BoardDetails } from '@zukumi/model/service';

/** Fetches a stored picture of the board. */
export type LoadPicture = (media: Id) => Promise<Pick<Blob, 'type' | 'arrayBuffer'>>;

/** The whole board with its pictures as one file, or why nobody could read it in again. */
export async function boardFileBlob(
  board: Pick<BoardDetails, 'name' | 'language'>,
  objects: readonly BoardObject[],
  load: LoadPicture,
): Promise<Blob | 'too_large' | 'too_many_objects'> {
  if (!fitsBoardFile(objects)) return 'too_many_objects';
  const { name, language } = board;
  const pictures = new Set(
    objects.flatMap((object) => (object.kind === 'image' ? [object.props.media] : [])),
  );
  const images: Record<Id, FileImage> = {};
  let bytes = 0;
  // One after the other, so that a board full of pictures does not fill the memory twice.
  for (const media of pictures) {
    const picture = await load(media);
    const data = toBase64(new Uint8Array(await picture.arrayBuffer()));
    bytes += data.length;
    if (bytes > limits.boardFileBytes) return 'too_large';
    images[media] = { type: typeOf(picture), data };
  }
  const content = JSON.stringify(writeBoardFile({ name, language, objects, images }));
  const blob = new Blob([content], { type: 'application/json' });
  return blob.size > limits.boardFileBytes ? 'too_large' : blob;
}

/** The server stores nothing but these types. */
const storedTypes = ['image/png', 'image/jpeg', 'image/webp'] as const;

function typeOf({ type }: Pick<Blob, 'type'>): FileImage['type'] {
  const known = storedTypes.find((each) => each === type);
  if (known === undefined) throw new Error(`No board has pictures of the type "${type}"`);
  return known;
}

/** Systems refuse some characters in names of files, and a leading dot hides the file. */
export function fileName(board: string): string {
  const name = board
    .replace(/[\p{Cc}\s\\/:*?"<>|]+/gu, ' ')
    .replace(/^[\s.]+/, '')
    .trim();
  return `${name === '' ? 'board' : name}.zukumi.json`;
}

const chunk = 0x80_00;

function toBase64(bytes: Uint8Array): Base64 {
  let text = '';
  for (let start = 0; start < bytes.length; start += chunk) {
    text += String.fromCharCode(...bytes.subarray(start, start + chunk));
  }
  return btoa(text);
}
