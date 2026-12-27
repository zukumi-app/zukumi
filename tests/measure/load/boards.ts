import type { APIRequestContext } from '@playwright/test';
import { createBoardWith, createFilledBoard } from '../../../apps/server/measure/prepare.ts';
import type { Database } from '../../../apps/server/src/database/database.ts';
import { pictures } from '../../../apps/server/test/support/pictures.ts';
import { referenceBoard } from '../../../packages/engine/dev/reference.ts';
import { address } from './stack.ts';

export interface MeasuredBoard {
  readonly requirement: string;
  readonly subject: string;
  readonly create: (database: Database, request: APIRequestContext) => Promise<string>;
}

/** The mixture of the quality requirements. All pictures look the same, but each is loaded on its own. */
async function createMixedBoard(
  database: Database,
  request: APIRequestContext,
  count: number,
): Promise<string> {
  const pictureIds: string[] = [];
  const board = await createBoardWith(database, `${String(count)} objects`, () =>
    referenceBoard(count).map((object, index) => {
      const counted = { ...object, createdSeq: index + 1 };
      if (counted.kind !== 'image') return counted;
      const media = crypto.randomUUID();
      pictureIds.push(media);
      return { ...counted, props: { ...counted.props, media } };
    }),
  );
  const [uploaded, ...others] = pictureIds;
  if (uploaded === undefined) throw new Error('The board has no picture');
  const response = await request.put(`/api/boards/${board}/media/${uploaded}`, {
    data: Buffer.from(pictures.png),
    headers: { origin: address, 'content-type': 'image/png' },
  });
  if (response.status() !== 201) throw new Error(`No picture: ${String(response.status())}`);
  const stored = await database
    .selectFrom('media')
    .selectAll()
    .where('id', '=', uploaded)
    .executeTakeFirstOrThrow();
  await database
    .insertInto('media')
    .values(others.map((id) => ({ ...stored, id })))
    .execute();
  return board;
}

export const smallBoard: MeasuredBoard = {
  requirement: 'Q-06',
  subject: '500 notes',
  create: (database) => createFilledBoard(database, 500),
};
export const referenceObjects: MeasuredBoard = {
  requirement: 'Q-01',
  subject: '5,000 objects of all kinds in the application',
  create: (database, request) => createMixedBoard(database, request, 5000),
};
export const largeBoard: MeasuredBoard = {
  requirement: 'Q-07',
  subject: '10,000 objects of all kinds',
  create: (database, request) => createMixedBoard(database, request, 10_000),
};
