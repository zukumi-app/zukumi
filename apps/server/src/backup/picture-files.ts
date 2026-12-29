import { join } from 'node:path';
import { idSchema } from '@zukumi/model';
import { namesIn } from './backup-set.ts';

const namePattern = /^[0-9a-f]{64}$/;

/** Every finished picture below the directory, as the id of its board and its checksum. */
export async function picturesIn(directory: string): Promise<string[]> {
  const pictures: string[] = [];
  for (const board of await namesIn(directory)) {
    if (!idSchema.safeParse(board).success) continue;
    const names = await namesIn(join(directory, board));
    pictures.push(
      ...names.filter((name) => namePattern.test(name)).map((name) => `${board}/${name}`),
    );
  }
  return pictures.toSorted();
}
