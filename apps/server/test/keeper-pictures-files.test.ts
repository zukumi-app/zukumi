import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { deletedPageSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import {
  eraseLeftFiles,
  eraseUnusedPictures,
  noteUnusedPictures,
} from '../src/keeper/unused-pictures.ts';
import {
  aylin,
  board,
  daysFromNow,
  erase,
  fileOf,
  files,
  keeper,
  pass,
  prepareTests,
  rowOf,
  server,
  show,
  takeAway,
  upload,
} from './keeper-pictures-setup.ts';

prepareTests();

it('VWC-05 AK1: with a picture sent once more should give it the whole time again', async () => {
  const picture = await upload();
  await noteUnusedPictures(keeper, new Date());

  await upload(picture);

  expect(await rowOf(picture)).toEqual({ unused: false });
});

it('VWC-05 AK1: with the same picture twice and one in use should keep the file', async () => {
  const [used, unused] = [await upload(), await upload()];
  await show(used);
  const file = await fileOf(used);

  const erased = await pass(31);

  expect(erased).toBe(1);
  expect(await rowOf(unused)).toBeNull();
  expect(existsSync(file)).toBe(true);
});

it('VWC-05 AK1: with the file just stored again should keep it for the picture to come', async () => {
  const picture = await upload();
  const file = await fileOf(picture);
  await noteUnusedPictures(keeper, new Date());
  const later = daysFromNow(31);
  await utimes(file, later, later);

  const erased = await erase(later);

  expect(erased).toBe(1);
  expect(existsSync(file)).toBe(true);
});

it('VWC-05 AK1: with a file that cannot be deleted should do the others and try again the next time', async () => {
  const [first, second] = [await upload(), await upload(randomUUID(), 'jpeg')];
  const [kept, gone] = [await fileOf(first), await fileOf(second)];
  await noteUnusedPictures(keeper, new Date());
  const later = daysFromNow(31);
  await eraseUnusedPictures(keeper, later);
  const discard = files.discard.bind(files);
  files.discard = (owner, name, now) =>
    kept.endsWith(name) ? Promise.reject(new Error('busy')) : discard(owner, name, now);

  const interrupted = await eraseLeftFiles(keeper, files, later);
  const isLeft = existsSync(kept);
  files.discard = discard;
  const repeated = await eraseLeftFiles(keeper, files, later);

  expect(interrupted).toMatchObject({ count: 1, failures: [{ message: 'busy' }] });
  expect(isLeft).toBe(true);
  expect(repeated).toEqual({ count: 1, failures: [] });
  expect([existsSync(kept), existsSync(gone)]).toEqual([false, false]);
});

it.each([
  [59, true],
  [61, false],
])('with a file without a picture for %d minutes should keep it: %s', async (minutes, isKept) => {
  const file = join(server.mediaDirectory, board, 'ab'.repeat(32));
  await mkdir(join(server.mediaDirectory, board));
  await writeFile(file, 'never finished');

  await erase(new Date(Date.now() + minutes * 60_000));

  expect(existsSync(file)).toBe(isKept);
});

it('with a file an interruption has put aside should bring it back for its picture', async () => {
  const picture = await upload();
  await show(picture);
  const file = await fileOf(picture);
  await rename(file, `${file}.gone`);

  await erase(daysFromNow(1));

  expect(existsSync(file)).toBe(true);
});

it('with files of a template or of a board the database does not know should leave them alone', async () => {
  const file = join(server.mediaDirectory, randomUUID(), 'ab'.repeat(32));
  await mkdir(dirname(file));
  await writeFile(file, 'of a board being copied');

  await erase(daysFromNow(400));

  expect(existsSync(file)).toBe(true);
});

/** Orders to delete everything that is deleted on the board for good. */
async function eraseForGood(): Promise<void> {
  const { items } = await aylin.get(`/api/boards/${board}/deleted`, deletedPageSchema);
  const { status } = await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: {
      steps: items.map(({ seq }) => seq),
      fingerprints: items.map(({ fingerprint }) => fingerprint),
    },
  });
  expect(status).toBe(202);
  const executed = await executeNextOrder(keeper, files, new Date(Date.now() + 60_000));
  expect(executed?.failure).toBeNull();
}

it('SVE-04 AK4: with a picture deleted for good should delete it at once, with its file', async () => {
  const picture = await upload();
  const file = await fileOf(picture);
  await utimes(file, daysFromNow(-1), daysFromNow(-1));
  await takeAway(await show(picture));
  await eraseForGood();

  const erased = await erase(new Date());

  expect(erased).toBe(1);
  expect(await rowOf(picture)).toBeNull();
  expect(existsSync(file)).toBe(false);
});

it('SVE-04 AK4: with the same picture still shown elsewhere should keep it', async () => {
  const picture = await upload();
  await show(picture);
  await takeAway(await show(picture));
  await eraseForGood();

  const erased = await erase(new Date());

  expect(erased).toBe(0);
  expect(await rowOf(picture)).toEqual({ unused: false });
});

it('VWC-05 AK2: with the period of its object over should not begin another one', async () => {
  const picture = await upload();
  await takeAway(await show(picture));
  await server.app.get(Documents).renewSnapshot(board);
  await sql`update deleted_object set deleted_at = now() - interval '31 days'`.execute(
    server.database,
  );

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.failures).toEqual([]);
  expect(await erase(new Date())).toBe(1);
  expect(await rowOf(picture)).toBeNull();
});
