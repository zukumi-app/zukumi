import { randomUUID } from 'node:crypto';
import { plainText, type Id, type Operation } from '@zukumi/model';
import { deletedPageSchema, type DeletedStep } from '@zukumi/model/service';
import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { connect } from '../src/database/database.ts';
import { Documents } from '../src/document/documents.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import { newNote, textOf } from './support/changes.ts';
import { idIn } from './support/client.ts';
import { asKeeper, createFiles, tablesWith } from './support/keeper.ts';
import { accountOf } from './support/server.ts';
import {
  aylin,
  copyOfVersion,
  jonas,
  keep,
  minuteMs,
  newFrame,
  other,
  prepareTests,
  restore,
  server,
  sharedBoard,
  textsOf,
  textsOn,
  work,
  write,
} from './history-setup.ts';

prepareTests();

/** What a browser sends to delete the step for good. */
const confirmed = (step?: DeletedStep) => ({
  steps: [step?.seq],
  fingerprints: [step?.fingerprint],
});

/** Everything the server has ordered, also what had to wait after a refusal. */
async function executeOrders(): Promise<unknown[]> {
  const place = await createFiles();
  const keeper = connect(asKeeper(server.databaseUrl));
  const failures: unknown[] = [];
  const later = new Date(Date.now() + 60 * minuteMs);
  for (;;) {
    const executed = await executeNextOrder(keeper, place.files, later);
    if (executed === null) break;
    failures.push(executed.failure);
  }
  await keeper.destroy();
  await place.remove();
  return failures;
}

async function deletedOn(board: Id): Promise<DeletedStep[]> {
  return (await aylin.get(`/api/boards/${board}/deleted`, deletedPageSchema)).items;
}

it('SVE-04 AK1: with deleted objects should list them by step with their contents', async () => {
  const board = await sharedBoard();
  const [first, second, third] = [
    await write(board, 'One'),
    await write(board, 'Two'),
    await write(board, 'Three'),
  ];
  await work(board, { op: 'delete', object: first }, { op: 'delete', object: second });
  await work(board, { op: 'delete', object: third });

  const steps = await deletedOn(board);

  expect(steps.map(({ ids }) => ids.toSorted())).toEqual([[third], [first, second].toSorted()]);
  expect(steps[0]?.objects.map((object) => plainText(textOf(object).content))).toEqual(['Three']);
  expect(steps[0]?.objects).toMatchObject([{ props: { author: null } }]);
});

/** How long the organization keeps deleted objects. */
async function setDays(days: number): Promise<void> {
  await server.database.updateTable('organization').set({ deleted_object_days: days }).execute();
}

it('SVE-04 AK1: with deleted objects should say when it was and how long they stay', async () => {
  const board = await sharedBoard();
  const object = await write(board, 'One');
  await setDays(7);
  const before = Date.now();
  await work(board, { op: 'delete', object });

  const { items, keptDays } = await aylin.get(`/api/boards/${board}/deleted`, deletedPageSchema);

  await setDays(30);
  expect(keptDays).toBe(7);
  expect(Date.parse(items[0]?.at ?? '')).toBeGreaterThanOrEqual(before);
});

it('SVE-04 AK2: with a step brought back should no longer list it', async () => {
  const board = await sharedBoard();
  const notes = [await write(board, 'One'), await write(board, 'Two')];
  await work(board, ...notes.map((object): Operation => ({ op: 'delete', object })));
  const [step] = await deletedOn(board);

  await work(board, ...(step?.ids ?? []).map((object): Operation => ({ op: 'restore', object })));

  expect(await textsOn(board)).toEqual(['One', 'Two']);
  expect(await deletedOn(board)).toEqual([]);
});

it('SVE-04 AK2: with notes deleted together with their frames should list each frame before its note', async () => {
  const board = await sharedBoard();
  const pairs = Array.from({ length: 10 }, () => ({ note: randomUUID(), frame: randomUUID() }));
  const objects = pairs.flatMap(({ note, frame }) => [note, frame]);
  await work(
    board,
    ...pairs.flatMap(({ note, frame }): Operation[] => [
      newFrame(frame),
      newNote(note),
      { op: 'set', object: note, props: { parent: frame } },
    ]),
  );
  await work(board, ...objects.map((object): Operation => ({ op: 'delete', object })));

  const [step] = await deletedOn(board);

  const ids = step?.ids ?? [];
  expect(ids.toSorted()).toEqual(objects.toSorted());
  expect(pairs.filter(({ note, frame }) => ids.indexOf(note) < ids.indexOf(frame))).toEqual([]);
});

it('SVE-04 AK1: with more steps than fit on a page should list each exactly once', async () => {
  const board = await sharedBoard();
  for (let count = 0; count < 23; count += 1) {
    await work(board, { op: 'delete', object: await write(board, 'Gone') });
  }
  const first = await aylin.get(`/api/boards/${board}/deleted`, deletedPageSchema);

  const second = await aylin.get(
    `/api/boards/${board}/deleted?cursor=${first.next ?? ''}`,
    deletedPageSchema,
  );

  const seqs = [...first.items, ...second.items].map(({ seq }) => seq);
  expect(new Set(seqs).size).toBe(23);
  expect(second.next).toBeNull();
});

it.each([
  ['view', 403],
  ['comment', 403],
  ['edit', 403],
  ['full', 202],
])(
  'SVE-04 AK4: with the right "%s" should answer %i to deleting for good',
  async (right, expected) => {
    const board = await sharedBoard(right);
    await work(board, { op: 'delete', object: await write(board, 'Gone') });
    const [step] = await deletedOn(board);

    const { status } = await jonas.request('POST', `/api/boards/${board}/deleted/erase`, {
      body: confirmed(step),
    });

    expect(status).toBe(expected);
  },
);

it('SVE-04 AK4: with a step erased should let nobody bring it back meanwhile', async () => {
  const board = await sharedBoard();
  const note = await write(board, 'Gone');
  await work(board, { op: 'delete', object: note });
  const [step] = await deletedOn(board);

  const { status } = await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: confirmed(step),
  });

  await work(board, { op: 'restore', object: note });
  expect(status).toBe(202);
  expect(await textsOn(board)).toEqual([]);
  expect(await deletedOn(board)).toEqual([]);
});

it('SVE-04 AK4: with a part of the step brought back since the person looked should delete nothing for good', async () => {
  const board = await sharedBoard();
  const [first, second] = [await write(board, 'One'), await write(board, 'Two')];
  await work(board, { op: 'delete', object: first }, { op: 'delete', object: second });
  const [step] = await deletedOn(board);
  await work(board, { op: 'restore', object: first });

  const { status } = await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: confirmed(step),
  });

  expect(status).toBe(412);
  expect(await deletedOn(board)).toMatchObject([{ ids: [second] }]);
});

it('SVE-04 AK4: with a tab that does not say what it has shown should ask to look again', async () => {
  const board = await sharedBoard();
  await work(board, { op: 'delete', object: await write(board, 'Gone') });
  const [step] = await deletedOn(board);

  const { status, body } = await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: { steps: [step?.seq] },
  });

  expect(status).toBe(412);
  expect(body).toMatchObject({ code: 'version_mismatch' });
  expect(await deletedOn(board)).toEqual([step]);
});

it('VWC-01 AK1: with objects erased for good should record how many, but not which', async () => {
  const board = await sharedBoard();
  const [first, second] = [await write(board, 'Quandelbirne'), await write(board, 'Gone')];
  await work(board, { op: 'delete', object: first }, { op: 'delete', object: second });
  const [step] = await deletedOn(board);
  await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: confirmed(step),
  });

  const events = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_type', 'before', 'after'])
    .where('action', '=', 'board.objects_erased')
    .where('target_id', '=', board)
    .execute();

  expect(events).toEqual([
    { actor_id: accountOf('aylin'), target_type: 'board', before: null, after: 2 },
  ]);
});

it('SVE-04 AK4: with a step erased should show, restore and copy no version with it', async () => {
  const hiddenText = 'Quandelbirne';
  const board = await sharedBoard();
  const [frame, gone] = [randomUUID(), await write(board, hiddenText)];
  await work(board, newFrame(frame), { op: 'set', object: gone, props: { parent: frame } });
  const inside = await write(board, 'Stays');
  await work(board, { op: 'set', object: inside, props: { parent: frame } });
  const { id } = await keep(board);
  await work(
    board,
    { op: 'delete', object: gone },
    { op: 'delete', object: inside },
    { op: 'delete', object: frame },
  );
  const [step] = await deletedOn(board);
  await write(board, 'Later');
  await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: confirmed(step),
  });

  const failures = await executeOrders();

  const copy = await copyOfVersion(aylin, board, id);
  await restore(aylin, board, id);
  expect(failures.at(-1)).toBeNull();
  expect(await textsOf(board, id)).toEqual([]);
  expect(await textsOn(idIn(copy))).toEqual([]);
  expect(await textsOn(board)).toEqual([]);
  expect(await tablesWith(server.database, hiddenText)).toEqual([]);
});

it('SVE-03 AK2: with an object whose period is over should still bring it back from a named version', async () => {
  const board = await sharedBoard();
  const note = await write(board, 'Long gone');
  const { id } = await keep(board);
  await work(board, { op: 'delete', object: note });
  await sql`
    update deleted_object set deleted_at = now() - interval '31 days'
    where object_id = ${note}::uuid
  `.execute(server.database);
  await server.app.get(Documents).renewSnapshot(board);
  const keeper = connect(asKeeper(server.databaseUrl));
  const result = await runRetentionIfDue(keeper, new Date());
  await keeper.destroy();

  const { status } = await restore(aylin, board, id);

  expect(result?.failures).toEqual([]);
  expect(result?.counts['objects']).toBe(1);
  expect(status).toBe(200);
  expect(await textsOn(board)).toEqual(['Long gone']);
});

it('SVE-04 AK4: with a browser that has missed the deletion should make it load everything', async () => {
  const board = await sharedBoard();
  const gone = await write(board, 'Gone');
  const { epoch, seq } = await server.app.get(Documents).standOf(board);
  await work(board, { op: 'delete', object: gone });
  const [step] = await deletedOn(board);
  await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: confirmed(step),
  });
  await executeOrders();
  // The other instance reads the board for the first time.
  const { copy, leave } = await other.app.get(Documents).follow(board, () => undefined);

  const answers = await Promise.all(
    [seq, step?.seq ?? 0].map((known) =>
      copy.read((contents) => contents.catchUp({ epoch, seq: known }).type),
    ),
  );

  leave();
  expect(answers).toEqual(['reload', 'catch_up']);
});

it('SVE-04 AK4: with only the frame erased should bring back what was in it without it', async () => {
  const board = await sharedBoard();
  const [frame, note] = [randomUUID(), await write(board, 'Stays')];
  await work(board, newFrame(frame), { op: 'set', object: note, props: { parent: frame } });
  const { id } = await keep(board);
  await work(
    board,
    { op: 'set', object: note, props: { parent: null } },
    { op: 'delete', object: frame },
  );
  await work(board, { op: 'delete', object: note });
  const [, step] = await deletedOn(board);
  await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: confirmed(step),
  });
  await executeOrders();

  await restore(aylin, board, id);

  const { objects } = await server.app.get(Documents).open(board);
  expect(objects).toMatchObject([{ id: note, props: { parent: null } }]);
});

it('SVE-04 AK4: with an order the keeper has not executed yet should no longer show it', async () => {
  const board = await sharedBoard();
  const gone = await write(board, 'Gone');
  await write(board, 'Stays');
  const { id } = await keep(board);
  await work(board, { op: 'delete', object: gone });
  const [step] = await deletedOn(board);
  await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: confirmed(step),
  });

  await restore(aylin, board, id);

  expect(await textsOf(board, id)).toEqual(['Stays']);
  expect(await textsOn(board)).toEqual(['Stays']);
});
