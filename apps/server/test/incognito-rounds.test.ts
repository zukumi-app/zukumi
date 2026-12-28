import { randomUUID } from 'node:crypto';
import { boardDocumentSchema, kinds, plainText, without, type Id } from '@zukumi/model';
import { boardEventPageSchema, type AgendaStep } from '@zukumi/model/service';
import { describe, expect, it, vi } from 'vitest';
import { newNote, richText, textOf, transaction } from './support/changes.ts';
import type { LiveConnection } from './support/live.ts';
import { hiddenNote, save, startRound, wholeView } from './support/rounds.ts';
import { accountOf } from './support/server.ts';
import {
  addOpenNote,
  advance,
  announcementMs,
  aylin,
  center,
  jonas,
  nothing,
  objectOn,
  patience,
  prepareTests,
  showAnother,
  shownRound,
  stateFor,
  turnOff,
  untilRevealMs,
  untilSentBefore,
} from './incognito-setup.ts';

prepareTests();

describe('with another round started without turning the mode off', () => {
  it('WRK-04 AK17: should tell nobody who works where, also not before it begins', async () => {
    const { board, moderating, writing } = await shownRound();
    const next = { x: 5, y: 6 };

    const { id: round } = await startRound(aylin, board, { center: next });
    writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 77.25, y: 1 } } });

    await untilSentBefore(moderating, jonas, board);
    const { incognito, serverTime } = await stateFor(jonas, board);
    expect(JSON.stringify(moderating.messages)).not.toContain('77.25');
    expect(incognito).toMatchObject({ round, center: next, endsAt: null });
    expect(Date.parse(incognito?.startsAt ?? '')).toBeLessThan(Date.parse(serverTime));
  });

  it('WRK-04 AK17: should keep new notes without an author until it begins, after an anonymous one', async () => {
    const { board, writing } = await shownRound({ names: 'anonymous' });
    await startRound(aylin, board, { names: 'shown' });

    const note = await addOpenNote(writing);

    expect(await objectOn(board, note)).toMatchObject({ props: { author: null } });
  });

  it('WRK-04 AK17: should leave the notes of the anonymous one without an author after the mode is off', async () => {
    const { board, writing } = await shownRound();
    for (const names of ['anonymous', 'shown'] as const) {
      const { id: round } = await startRound(aylin, board, { names });
      advance(announcementMs);
      await save(writing, hiddenNote(round, { content: richText(names) }));
      await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);
      await vi.waitUntil(async () => {
        advance(untilRevealMs);
        return (await stateFor(aylin, board)).round === null;
      }, patience);
    }

    const { incognito } = await stateFor(aylin, board);
    const { status } = await turnOff(aylin, board, incognito?.round ?? '');

    const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
    const authors = objects.map((object) => [
      plainText(textOf(object).content),
      object.kind === 'note' ? object.props.author : undefined,
    ]);
    expect(status).toBe(200);
    expect(Object.fromEntries(authors)).toEqual({ anonymous: null, shown: accountOf('jonas') });
  });

  it('WRK-04 AK16, AK17: should turn all of them off at once', async () => {
    const { board } = await shownRound();
    const round = await showAnother(board);

    const { status } = await turnOff(aylin, board, round);

    expect(status).toBe(200);
    expect((await stateFor(aylin, board)).incognito).toBeNull();
  });
});

it('WRK-04 AK12, SVE-08 AK1: with a step that starts a round should take the point of whoever goes on and record it once', async () => {
  const board = await aylin.createBoard();
  const settings = without(wholeView, 'center', 'durationMs');
  const step: AgendaStep = {
    ...{ id: randomUUID(), brief: '', frame: null, durationMs: 60_000, tools: null },
    activity: { type: 'hidden', settings },
  };
  const { version } = await stateFor(aylin, board);
  const path = `/api/boards/${board}/workshop/agenda`;
  await aylin.request('PUT', path, {
    body: { steps: [step] },
    headers: { 'if-match': `"${String(version)}"` },
  });

  const unknown = await aylin.request('POST', `${path}/next`, { body: { from: null } });
  const { status } = await aylin.request('POST', `${path}/next`, { body: { from: null, center } });

  expect([unknown.status, status]).toEqual([400, 200]);
  expect((await stateFor(aylin, board)).incognito).toMatchObject({ center });
  const { items } = await aylin.get(`/api/boards/${board}/events`, boardEventPageSchema);
  expect(items.map(({ happening }) => happening.kind)).toEqual(['round_started']);
});

it('WRK-04 AK2, SVE-08 AK1: with hidden notes written and revealed should record nothing but the start of the round', async () => {
  const { board, writing } = await shownRound();
  const { id: round } = await startRound(aylin, board);
  advance(announcementMs);
  await save(writing, hiddenNote(round));

  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);

  await vi.waitUntil(async () => {
    advance(untilRevealMs);
    return (await stateFor(aylin, board)).round === null;
  }, patience);
  const { items } = await aylin.get(`/api/boards/${board}/events`, boardEventPageSchema);
  const others = items.filter(({ happening }) => happening.kind !== 'access_changed');
  expect(others.map(({ happening, by }) => [happening.kind, by?.id])).toEqual([
    ['round_started', accountOf('aylin')],
    ['round_started', accountOf('aylin')],
  ]);
});

/** Lays a pad, and tells how to take a note from it. */
async function padOn(moderating: LiveConnection, writing: LiveConnection, assignee: Id | null) {
  const pad = randomUUID();
  const props = { ...kinds.pad.defaults(), x: 0, y: 0, order: 'V00000', assignee };
  const lay = transaction({ op: 'create', object: pad, kind: 'pad', props });
  moderating.send({ type: 'transactions', transactions: [lay] });
  await moderating.next('results');
  const take = async () => {
    const note = randomUUID();
    const taking = transaction(newNote(note, { pad }));
    writing.send({ type: 'transactions', transactions: [taking] });
    const { results } = await writing.next('results', (message) =>
      message.results.some((result) => result.transaction === taking.id),
    );
    return { note, result: results.find((result) => result.transaction === taking.id) };
  };
  return { pad, take };
}

it.each(['shown', 'withheld'] as const)(
  'NOT-09 AK4: with names %s should give no note from a personal pad until Incognito is turned off',
  async (names) => {
    const { board, round, moderating, writing } = await shownRound({ names });
    const { take } = await padOn(moderating, writing, accountOf('jonas'));

    const during = await take();
    await turnOff(aylin, board, round);
    const afterwards = await take();

    expect(during.result).toMatchObject({ status: 'rejected', reason: 'locked_by_round' });
    expect(afterwards.result).toMatchObject({ status: 'accepted' });
  },
);

it('NOT-09 AK4, WRK-04 AK15: with a note from a shared pad after a round without names should store no pad', async () => {
  const { board, moderating, writing } = await shownRound({ names: 'withheld' });
  const { pad, take } = await padOn(moderating, writing, null);

  const { note } = await take();

  await moderating.next('entries', ({ entries }) => JSON.stringify(entries).includes(note));
  const told = moderating.of('entries').filter((each) => JSON.stringify(each).includes(note));
  expect(await objectOn(board, note)).toMatchObject({ props: { author: null, pad: null } });
  expect(JSON.stringify(told)).not.toContain(pad);
});
