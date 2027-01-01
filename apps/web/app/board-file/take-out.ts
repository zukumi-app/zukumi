import { fitsBoardFile, limits, type BoardObject, type Id } from '@zukumi/model';
import type { BoardDetails } from '@zukumi/model/service';
import { hasLost, stillOf } from '../exporting/still-board';
import { runFileJob } from '../worker/run-file-job';

/** Fetches a stored picture of the board. */
export type LoadPicture = (media: Id) => Promise<Blob>;

/** The whole board with its pictures as one file, or why nobody could read it in again. */
export async function boardFileBlob(
  { name, language }: Pick<BoardDetails, 'name' | 'language'>,
  objects: readonly BoardObject[],
  load: LoadPicture,
  signal?: AbortSignal,
): Promise<Blob | 'too_large' | 'too_many_objects'> {
  if (!fitsBoardFile(objects)) return 'too_many_objects';
  const pictures = new Set(
    objects.flatMap((object) => (object.kind === 'image' ? [object.props.media] : [])),
  );
  const images = new Map<Id, Blob>();
  let characters = 0;
  for (const media of pictures) {
    const picture = await load(media);
    // Three bytes become four characters.
    characters += 4 * Math.ceil(picture.size / 3);
    if (characters > limits.boardFileBytes) return 'too_large';
    images.set(media, picture);
  }
  const taken = { content: { name, language, images }, items: objects };
  const { content } = await runFileJob(
    'writeBoardFile',
    taken,
    signal === undefined ? {} : { signal },
  );
  return content;
}

/** Makes a file of the board, and once more if something in it may no longer be seen by then. */
export async function withoutLost<Made>(
  objects: () => readonly BoardObject[],
  make: (objects: readonly BoardObject[]) => Promise<Made>,
): Promise<Made> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const taken = objects();
    const file = await make(taken);
    if (!hasLost(stillOf(taken, false), stillOf(objects(), false).view)) return file;
  }
  throw new Error('The board has changed once more.');
}

/** Systems refuse some characters in names of files, and a leading dot hides the file. */
export function fileName(board: string): string {
  const name = board
    .replace(/[\p{Cc}\s\\/:*?"<>|]+/gu, ' ')
    .replace(/^[\s.]+/, '')
    .trim();
  return `${name === '' ? 'board' : name}.zukumi.json`;
}
