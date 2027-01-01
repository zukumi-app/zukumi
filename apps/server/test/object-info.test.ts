import { randomUUID } from 'node:crypto';
import { limits } from '@zukumi/model';
import { meSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { recordMarks } from '../src/object-info/record-marks.ts';
import { newNote } from './support/changes.ts';
import { codeOf, createLink, joinedGuest } from './support/guests.ts';
import { accountOf } from './support/server.ts';
import {
  minute,
  server,
  aylin,
  jonas,
  board,
  openNewBoard,
  setTo,
  changeAs,
  change,
  changeLate,
  move,
  newCard,
  pathTo,
  infoOf,
  storedRows,
  nothing,
  sealed,
  endIncognito,
  shownRound,
  noteOfRound,
  changedBy,
  setUp,
  prepare,
  tearDown,
} from './support/object-info.ts';

beforeAll(setUp);

beforeEach(prepare);

afterAll(tearDown);

it('OBJ-15 AK1: with an object created by one person and changed by another should name both with the time', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));
  server.advanceTime(5 * minute);
  await change('jonas', move(card));

  const { created, changed } = await infoOf(card, jonas);

  expect(created).toMatchObject({ by: { id: accountOf('aylin') }, isGuest: false });
  expect(changed).toMatchObject({ by: { id: accountOf('jonas') }, isGuest: false });
  expect(Date.parse(changed?.at ?? '') - Date.parse(created?.at ?? '')).toBeGreaterThanOrEqual(
    5 * minute,
  );
  // Nothing more exact than the minute is stored.
  expect([created?.at, changed?.at].map((at) => at?.slice(-8))).toEqual([':00.000Z', ':00.000Z']);
});

it('OBJ-15 AK2: with only another place among the layers should count as no change', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));

  await change('jonas', { op: 'set', object: card, props: { order: 'V00009' } });

  expect((await infoOf(card)).changed).toBeNull();
});

it('OBJ-15 AK2: with an object deleted and brought back should keep who has created it', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));
  await change('jonas', { op: 'delete', object: card });

  await change('jonas', { op: 'restore', object: card });

  expect(await infoOf(card)).toMatchObject({
    created: { by: { id: accountOf('aylin') } },
    changed: { by: { id: accountOf('jonas') } },
  });
});

it('OBJ-15 AK2: with an object from before the setting brought back should not claim that somebody created it then', async () => {
  await setTo({ recordsChanges: false });
  const card = randomUUID();
  await change('aylin', newCard(card));
  await setTo({ recordsChanges: true });
  await change('aylin', { op: 'delete', object: card });

  await change('jonas', { op: 'restore', object: card });

  expect(await infoOf(card)).toMatchObject({
    created: null,
    changed: { by: { id: accountOf('jonas') } },
  });
});

it('BRD-09 AK4: with a new board should store nothing about people', async () => {
  await openNewBoard();
  const card = randomUUID();
  await change('aylin', newCard(card), move(card));

  const answer = await aylin.request('GET', pathTo(card));

  expect(await storedRows()).toEqual([]);
  expect([answer.status, codeOf(answer)]).toEqual([404, 'not_found']);
});

it('BRD-09 AK4: with the setting turned off should delete everything at once, also for when it is turned on again', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));

  await setTo({ recordsChanges: false });

  expect(await storedRows()).toEqual([]);
  await setTo({ recordsChanges: true });
  expect(await infoOf(card)).toEqual(nothing);
});

it('OBJ-15 AK4: with a guest without an account changing something should tell the others only that it was a guest', async () => {
  const { token } = await createLink(aylin, board, 'edit');
  const guest = await joinedGuest(server.url, token);
  const { person } = await guest.get('/api/me', meSchema);
  const card = randomUUID();
  await change('aylin', newCard(card));

  await changeAs(person.id, move(card));

  expect((await infoOf(card)).changed).toMatchObject({ by: null, isGuest: true });
  expect(JSON.stringify(await storedRows())).not.toContain(person.id);
});

it('OBJ-15 AK4: with a guest of the organization should store no person and tell the guest nothing', async () => {
  await aylin.share(board, accountOf('lotte'), 'edit');
  const lotte = await server.signIn('lotte');
  const card = randomUUID();
  await change('lotte', newCard(card));

  const answer = await lotte.request('GET', pathTo(card));

  expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
  expect(await infoOf(card)).toMatchObject({ created: { by: null, isGuest: true } });
  expect(JSON.stringify(await storedRows())).not.toContain(accountOf('lotte'));
});

it('OBJ-15 AK3: with Incognito should tell nothing and store nobody', async () => {
  const [before, during] = [randomUUID(), randomUUID()];
  await change('aylin', newCard(before));
  await change('jonas', move(before));
  await shownRound();

  await change('jonas', move(before, 70), newCard(during));

  const answer = await aylin.request('GET', pathTo(before));
  expect(codeOf(answer)).toBe('round_running');
  const rows = await storedRows();
  expect(rows).toContainEqual(sealed(during));
  expect(rows).toContainEqual(
    expect.objectContaining({ object_id: before, changed_by: null, changed_at: null }),
  );
  endIncognito();
  expect(await infoOf(before)).toMatchObject({
    created: { by: { id: accountOf('aylin') } },
    changed: null,
  });
});

it('OBJ-15 AK3: with things from Incognito changed by whoever made them should never name that person', async () => {
  const [note, converted, card] = [randomUUID(), randomUUID(), randomUUID()];
  await shownRound();
  await change('jonas', newNote(note), newNote(converted), newCard(card));
  endIncognito();

  await change('jonas', { op: 'convert', object: converted, kind: 'card' });
  await change('jonas', move(note), move(converted), move(card));

  for (const object of [note, converted, card]) {
    expect(await infoOf(object)).toEqual(nothing);
  }
  expect(JSON.stringify(await storedRows())).not.toContain(accountOf('jonas'));
});

it('OBJ-15 AK3: with a card that arrives late from a round without names should never name whoever made it and changes it later', async () => {
  const card = randomUUID();
  const look = { format: 'normal', scale: 1, color: 'straw' } as const;
  const round = await shownRound({ names: 'anonymous', others: 'count', look });
  endIncognito();
  await changeLate('jonas', round, newCard(card));

  await change('jonas', move(card));

  expect(await storedRows()).toEqual([sealed(card)]);
  expect(await infoOf(card)).toEqual(nothing);
});

it('OBJ-15 AK3: with a card that arrives when it is too late for the notes of its round should not name anybody either', async () => {
  const card = randomUUID();
  const look = { format: 'normal', scale: 1, color: 'straw' } as const;
  const round = await shownRound({ names: 'anonymous', others: 'count', look });
  server.advanceTime(limits.lateFromRoundMs);

  await changeLate('jonas', round, newCard(card));
  await change('jonas', move(card));

  expect(await storedRows()).toEqual([sealed(card)]);
});

it('OBJ-15 AK3: with a card changed when it is too late for the notes of the round should not name anybody', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));
  const look = { format: 'normal', scale: 1, color: 'straw' } as const;
  const round = await shownRound({ names: 'anonymous', others: 'count', look });
  server.advanceTime(limits.lateFromRoundMs);

  await changeLate('jonas', round, move(card));

  expect(JSON.stringify(await storedRows())).not.toContain(accountOf('jonas'));
});

it.each(['anonymous', 'withheld'] as const)(
  'OBJ-15 AK3: with the names of a round %s should never name whoever wrote a note and changes it later',
  async (names) => {
    const note = await noteOfRound(names);

    await change('jonas', move(note), { op: 'convert', object: note, kind: 'card' }, move(note, 9));

    expect(await storedRows()).toEqual([sealed(note)]);
    expect(await infoOf(note)).toEqual(nothing);
  },
);

it('OBJ-15 AK3: with the setting turned on after Incognito should not name anybody for what came from it', async () => {
  await setTo({ recordsChanges: false });
  const card = randomUUID();
  await shownRound();
  await change('jonas', newCard(card));
  endIncognito();

  await setTo({ recordsChanges: true });
  await change('jonas', move(card));

  expect(await storedRows()).toEqual([sealed(card)]);
});

it('OBJ-15 AK3: with the names on notes turned off should not name anybody for a note, but for a card', async () => {
  const [note, card] = [randomUUID(), randomUUID()];
  await change('jonas', newNote(note), newCard(card));

  await setTo({ authorDisplay: 'never' });

  expect((await infoOf(note)).created).toMatchObject({ by: null, isGuest: false });
  expect((await infoOf(card)).created).toMatchObject({ by: { id: accountOf('jonas') } });
});

it('OBJ-15 AK2: with an ordinary object converted by somebody else should count as a change', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));

  await change('jonas', { op: 'convert', object: card, kind: 'shape' });

  expect(await infoOf(card)).toMatchObject({
    created: { by: { id: accountOf('aylin') } },
    changed: { by: { id: accountOf('jonas') } },
  });
});

it('OBJ-15 AK1: with an object that does not exist should say so', async () => {
  const answer = await aylin.request('GET', pathTo(randomUUID()));

  expect([answer.status, codeOf(answer)]).toEqual([404, 'not_found']);
});

it('OBJ-15 AK6: with somebody going through many objects should stop after twenty within a minute', async () => {
  const card = randomUUID();
  await change('aylin', newCard(card));
  for (let count = 0; count < 20; count += 1) await infoOf(card);

  const answer = await aylin.request('GET', pathTo(card));

  expect([answer.status, codeOf(answer)]).toEqual([429, 'rate_limited']);
});

it('OBJ-15 AK2: with the same person changing it again within a minute should not write again', async () => {
  const card = randomUUID();
  const marks = new Map([[card, changedBy('jonas')]]);
  const writes = () =>
    sql`select xmin::text from object_info where object_id = ${card}`.execute(server.database);
  await recordMarks(server.database, board, marks, new Date('2026-12-01T10:00:01.000Z'));
  const { rows: before } = await writes();

  await recordMarks(server.database, board, marks, new Date('2026-12-01T10:00:59.000Z'));

  expect(before).toHaveLength(1);
  expect((await writes()).rows).toEqual(before);
});

it('OBJ-15 AK2: with very many objects moved at once should keep all of them', async () => {
  const marks = new Map(Array.from({ length: 10_000 }, () => [randomUUID(), changedBy('jonas')]));

  await recordMarks(server.database, board, marks, new Date('2026-12-01T10:00:00.000Z'));

  expect(await storedRows()).toHaveLength(10_000);
});
