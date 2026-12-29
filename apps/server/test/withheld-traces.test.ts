import { randomUUID } from 'node:crypto';
import { workshopStateSchema } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { newNote } from './support/changes.ts';
import { idIn, type Client } from './support/client.ts';
import {
  first,
  aylin,
  jonas,
  mira,
  emil,
  opened,
  join,
  change,
  boardWithFrame,
  hide,
  show,
  documentFor,
  waitUntilShown,
  addPicture,
  newImage,
  statusOfPicture,
  startVote,
  openVoteWith,
  ownVotes,
  closeVote,
  boardWithRemovedRow,
  newHolder,
  setUp,
  prepare,
  reset,
  tearDown,
} from './support/withheld.ts';

beforeAll(setUp);

beforeEach(prepare);

afterEach(reset);

afterAll(tearDown);

it('WRK-13 AK2: with a vote about a hidden note should leave it out of the ranking', async () => {
  const { board, frame, note } = await boardWithFrame();
  const votes = `/api/boards/${board}/votes`;
  const id = idIn(await startVote(board, null));
  await mira.request('PUT', `${votes}/${id}/choices/${note}`, { body: { votes: 1 } });
  await jonas.request('POST', `${votes}/${id}/close`);
  const observer = await join(emil, board);

  await hide(jonas, board, frame);

  const { state } = await observer.next(
    'workshop',
    (message) => message.state.vote?.result?.ranking.length === 0,
  );
  const { vote } = await mira.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  // More people than votes would show that some are missing.
  expect(state.vote?.result?.voters).toBe(0);
  expect(vote?.result).toEqual({ ranking: [], voters: 0 });
});

it('WRK-07 AK7: with a voted note hidden should give the votes back as if it was deleted', async () => {
  const boards = [await boardWithFrame(), await boardWithFrame()] as const;
  const votes = await Promise.all(
    boards.map(({ board, note }) => openVoteWith(board, [mira, note])),
  );
  const [hidden, deleted] = boards;
  await hide(jonas, hidden.board, hidden.frame);
  await change(aylin, deleted.board, { op: 'delete', object: deleted.note });

  const own = await Promise.all(
    boards.map(({ board }, index) => ownVotes(mira, board, votes[index] ?? '')),
  );

  expect(own.map(({ choices, left }) => ({ choices, left }))).toEqual([
    { choices: [], left: 1 },
    { choices: [], left: 1 },
  ]);
});

it('WRK-07 AK7: with a voted note shown again before the end should count its votes', async () => {
  const { board, frame, note } = await boardWithFrame();
  const vote = await openVoteWith(board, [mira, note]);
  await hide(jonas, board, frame);
  await show(jonas, board, frame);
  waitUntilShown();

  const result = await closeVote(board, vote);

  expect(result).toEqual({ ranking: [{ object: note, votes: 1 }], voters: 1 });
});

it('WRK-13 AK2: with a vote ended while notes are hidden should never tell about their votes', async () => {
  const { board, frame, note } = await boardWithFrame();
  const open = randomUUID();
  await change(aylin, board, newNote(open, { x: 2_000 }));
  const vote = await openVoteWith(board, [mira, open], [aylin, note]);
  await hide(jonas, board, frame);

  const during = await closeVote(board, vote);

  await show(jonas, board, frame);
  waitUntilShown();
  const { vote: later } = await mira.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  expect(during).toEqual({ ranking: [{ object: open, votes: 1 }], voters: 1 });
  expect(later?.result).toEqual(during);
});

it('WRK-13 AK2: with a table hidden should keep the texts of its removed rows from everybody', async () => {
  const { board, table, returnRow } = await boardWithRemovedRow();

  const result = await change(mira, board, returnRow);

  const kept = await first.database
    .selectFrom('removed_text')
    .select('field')
    .where('board_id', '=', board)
    .execute();
  expect(result).toMatchObject({
    status: 'accepted',
    overruled: [{ object: table, cause: 'deleted' }],
  });
  expect(JSON.stringify(opened.map(({ messages }) => messages).slice(-1))).not.toContain('Zwirbel');
  expect(kept).toEqual([]);
});

it('with a table shown again should still bring back the texts of its removed rows', async () => {
  const { board, frame, table, cell, returnRow } = await boardWithRemovedRow();
  await show(jonas, board, frame);
  waitUntilShown();

  await change(mira, board, returnRow);

  const { objects } = await documentFor(mira, board);
  const { content } = objects.find(({ id }) => id === table)?.texts[cell] ?? {};
  expect(JSON.stringify(content)).toContain('Zwirbelkranz im Moos');
});

it.each(['frame', 'lanes'] as const)(
  'WRK-13 AK2: with something deleted from hidden %s should let nobody bring it back',
  async (kind) => {
    const { board, frame } = await boardWithFrame();
    const [holder, deleted] = [randomUUID(), randomUUID()];
    const place = { x: 20, y: 320, order: 'V00001', parent: frame };
    await change(
      aylin,
      board,
      newHolder(kind, holder, place),
      newNote(deleted, { x: 30, y: 330, parent: holder }),
    );
    await change(aylin, board, { op: 'delete', object: deleted });
    await hide(jonas, board, frame);

    const restored = await change(mira, board, { op: 'restore', object: deleted });

    const replaced = await change(mira, board, newNote(deleted));
    expect(restored).toMatchObject({ overruled: [{ object: deleted, cause: 'deleted' }] });
    expect(replaced).toMatchObject({ status: 'rejected', reason: 'id_taken' });
    expect((await documentFor(mira, board)).objects.map(({ id }) => id)).not.toContain(deleted);
  },
);

it('WRK-13 AK2: with a frame hidden should no longer keep its contents in the saved board', async () => {
  const { board, frame, note } = await boardWithFrame();

  await hide(jonas, board, frame);

  const { objects } = await first.database
    .selectFrom('board_snapshot')
    .select('objects')
    .where('board_id', '=', board)
    .executeTakeFirstOrThrow();
  expect(objects.map(({ id }) => id)).toEqual([frame]);
  expect(JSON.stringify(objects)).not.toContain(note);
});

it('WRK-13 AK2: with a picture only in a hidden frame should not deliver it to others', async () => {
  const { board, frame } = await boardWithFrame();
  const picture = await addPicture(board);
  await change(aylin, board, newImage(picture, frame));
  const statusFor = (client: Client) => statusOfPicture(client, board, picture);
  const before = await statusFor(mira);

  await hide(jonas, board, frame);

  // Each instance has files of its own in the tests, and this one has the picture.
  const moderator = await first.signIn('jonas');
  const during = await Promise.all([moderator, aylin, mira, emil].map(statusFor));
  await show(jonas, board, frame);
  expect(before).toBe(200);
  expect(during).toEqual([200, 200, 404, 404]);
  expect(await statusFor(mira)).toBe(200);
});

it('WRK-13 AK2: with the id of a hidden picture should not get it by adding it again', async () => {
  const { board, frame } = await boardWithFrame();
  const picture = await addPicture(board);
  await change(aylin, board, newImage(picture, frame));
  await hide(jonas, board, frame);

  const result = await change(mira, board, newImage(picture, null));

  expect(result).toMatchObject({ status: 'rejected', reason: 'invalid' });
  expect(await statusOfPicture(mira, board, picture)).toBe(404);
});

it('with a picture shown elsewhere as well should still deliver it', async () => {
  const { board, frame } = await boardWithFrame();
  const picture = await addPicture(board);
  await change(aylin, board, newImage(picture, frame), newImage(picture, null));

  await hide(jonas, board, frame);

  expect(await statusOfPicture(await first.signIn('emil'), board, picture)).toBe(200);
});

it('WRK-13 AK2: with a hidden picture that comes back with a deleted object should not take it into copies and templates', async () => {
  const { board, frame } = await boardWithFrame();
  const picture = await addPicture(board);
  const deleted = randomUUID();
  const restorable = { ...newImage(picture, null), object: deleted };
  // Without anything left to see, there would be nothing to make a template of.
  const visible = newNote(randomUUID());
  await change(aylin, board, newImage(picture, frame), restorable, visible);
  await change(aylin, board, { op: 'delete', object: deleted });
  await hide(aylin, board, frame);
  const back = await change(aylin, board, { op: 'restore', object: deleted });
  const headers = () => ({ 'idempotency-key': randomUUID() });

  const copy = await aylin.request('POST', `/api/boards/${board}/copies`, {
    headers: headers(),
    body: { name: 'Copy', withVoteResults: false },
  });
  const template = await aylin.request('POST', '/api/own-templates', {
    headers: headers(),
    body: { board, frame: null, name: 'Template', audience: { type: 'personal' } },
  });

  const [inCopy, inTemplate] = await Promise.all([
    first.database.selectFrom('media').select('id').where('board_id', '=', idIn(copy)).execute(),
    first.database
      .selectFrom('template_media')
      .select('id')
      .where('template_id', '=', idIn(template))
      .execute(),
  ]);
  expect([back?.status, copy.status, template.status]).toEqual(['accepted', 201, 201]);
  expect([inCopy, inTemplate]).toEqual([[], []]);
});

it.each(['frames', 'objects'])(
  'WRK-13 AK2: with a frame hidden among the %s should keep back the question of its closed vote until it is shown',
  async (kind) => {
    const { board, frame } = await boardWithFrame();
    await closeVote(board, idIn(await startVote(board, frame)));
    const path = `/api/boards/${board}/${kind}/${frame}`;
    const answers = () =>
      Promise.all(
        ['workshop', 'votes', 'events'].map(async (area) => {
          const { body } = await emil.request('GET', `/api/boards/${board}/${area}`);
          return JSON.stringify(body).includes('Which first?');
        }),
      );

    await aylin.request('POST', `${path}/hide`);
    const whileHidden = await answers();
    await aylin.request('POST', `${path}/show`);
    waitUntilShown();

    expect(whileHidden).toEqual([false, false, false]);
    expect(await answers()).toEqual([true, true, true]);
  },
);

it('WRK-13 AK2: with a frame hidden should copy only the votes that are not about it', async () => {
  const { board, frame } = await boardWithFrame();
  await closeVote(board, idIn(await startVote(board, frame)));
  await closeVote(board, idIn(await startVote(board, null)));
  await hide(aylin, board, frame);

  const copy = await aylin.request('POST', `/api/boards/${board}/copies`, {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Copy', withVoteResults: true },
  });

  const copied = await first.database
    .selectFrom('vote')
    .select('id')
    .where('board_id', '=', idIn(copy))
    .execute();
  expect(copied).toHaveLength(1);
});
