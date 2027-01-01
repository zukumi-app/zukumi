import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import {
  boardDocumentSchema,
  kinds,
  plainText,
  without,
  type Id,
  type Presence,
} from '@zukumi/model';
import { boardEventPageSchema, readingMs, type AgendaStep } from '@zukumi/model/service';
import { describe, expect, it, vi } from 'vitest';
import { newNote, richText, textOf, transaction } from './support/changes.ts';
import type { LiveConnection } from './support/live.ts';
import { hiddenNote, save, startRound, wholeView } from './support/rounds.ts';
import { accountOf } from './support/server.ts';
import {
  addOpenNote,
  advance,
  advanceWhileReading,
  announceUnheard,
  announceLate,
  announceWhileReading,
  announcementMs,
  aylin,
  center,
  changeUnheard,
  endIncognito,
  join,
  jonas,
  nothing,
  objectOn,
  patience,
  pointUntilSeen,
  prepareTests,
  showAnother,
  shownRound,
  stateFor,
  untilRevealMs,
  untilSentBefore,
  withLaterLookLocked,
  withLockedRounds,
  withUnreadableRounds,
} from './incognito-setup.ts';

prepareTests();

describe('with another round started before the mode has ended', () => {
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

  it('WRK-04 AK17: should leave the notes of the anonymous one without an author after the mode has ended', async () => {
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

    endIncognito();

    const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
    const authors = objects.map((object) => [
      plainText(textOf(object).content),
      object.kind === 'note' ? object.props.author : undefined,
    ]);
    expect(Object.fromEntries(authors)).toEqual({ anonymous: null, shown: accountOf('jonas') });
  });

  it('WRK-04 AK16, AK17: should end with the last of them', async () => {
    const { board } = await shownRound();
    await showAnother(board);

    endIncognito();

    expect((await stateFor(aylin, board)).incognito).toBeNull();
  });
});

it('WRK-04 AK16: should tell everybody that the mode is over, also if it ends while the server reads', async () => {
  const { board, moderating, writing } = await shownRound();
  const { version } = await stateFor(aylin, board);

  await advanceWhileReading(board, readingMs);

  for (const connection of [moderating, writing]) {
    const { state } = await connection.next(
      'workshop',
      ({ state: { incognito, version: told } }) => told > version && incognito === null,
    );
    expect(state.round).toBeNull();
  }
});

describe('with the time to read over before the next round begins', () => {
  it.each(['anonymous', 'withheld'] as const)(
    'WRK-04 AK17: should keep the names back until it begins, although the time to read is over, after one with names %s',
    async (names) => {
      const { board, round, writing } = await shownRound({ names });
      await startRound(aylin, board, { names: 'shown' });
      advance(readingMs);

      const { incognito, serverTime } = await stateFor(jonas, board);
      const note = await addOpenNote(writing);
      advance(announcementMs - readingMs);
      const { incognito: next } = await stateFor(jonas, board);

      expect(incognito).toMatchObject({ unnamedBy: round, endsAt: null });
      expect(Date.parse(incognito?.startsAt ?? '')).toBeLessThan(Date.parse(serverTime));
      expect(await objectOn(board, note)).toMatchObject({ props: { author: null } });
      expect(next).not.toHaveProperty('unnamedBy');
    },
  );

  it('WRK-04 AK16: should name new notes if it was announced only after the mode has ended', async () => {
    const { board, writing } = await shownRound({ names: 'anonymous' });
    endIncognito();
    await startRound(aylin, board, { names: 'shown' });

    const note = await addOpenNote(writing);

    const { incognito } = await stateFor(jonas, board);
    expect(incognito).not.toHaveProperty('unnamedBy');
    expect(await objectOn(board, note)).toMatchObject({ props: { author: accountOf('jonas') } });
  });
});

describe('with somebody pointing after the time to read, before the next round begins', () => {
  it('WRK-04 AK17: should show no pointer after a change of the workshop', async () => {
    const { board, moderating, writing } = await shownRound({ names: 'anonymous' });
    await startRound(aylin, board, { names: 'shown' });
    advance(readingMs);
    const { version } = await stateFor(aylin, board);
    const brief = 'Look around';

    await aylin.request('PATCH', `/api/boards/${board}/workshop`, {
      body: { brief },
      headers: { 'if-match': `"${String(version)}"` },
    });
    for (const connection of [moderating, writing]) {
      await connection.next('workshop', ({ state }) => state.brief === brief);
    }
    writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 88.25, y: 1 } } });

    await untilSentBefore(moderating, jonas, board);
    expect(JSON.stringify(moderating.messages)).not.toContain('88.25');
  });

  it('WRK-04 AK17: should show no pointer if the news of the next round got lost', async () => {
    const { board, round, moderating, writing } = await shownRound({ names: 'anonymous' });
    await announceUnheard(board);
    advance(readingMs);
    // Every instance has noticed by then that the time to read is over.
    for (const connection of [moderating, writing]) {
      await connection.next(
        'workshop',
        ({ state: { incognito } }) => incognito !== null && incognito.round !== round,
      );
    }

    writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 99.25, y: 1 } } });

    await untilSentBefore(moderating, jonas, board);
    expect(JSON.stringify(moderating.messages)).not.toContain('99.25');
  });

  it('WRK-04 AK17: should show no pointer if the next round is still being saved when the time is over', async () => {
    const { board, moderating, writing } = await shownRound({ names: 'anonymous' });
    const pointAt = (x: number): void => {
      writing.send({ type: 'presence', presence: { ...nothing, pointer: { x, y: 1 } } });
    };

    await announceLate(board, () => {
      pointAt(66.25);
    });
    await untilSentBefore(moderating, jonas, board);
    pointAt(55.25);
    await untilSentBefore(moderating, jonas, board);

    const messages = JSON.stringify(moderating.messages);
    expect(messages).not.toContain('66.25');
    expect(messages).not.toContain('55.25');
  });
});

it('WRK-04 AK17: should not call the mode over if the next round is announced while the server reads', async () => {
  const board = await aylin.createBoard();
  await showAnother(board, { names: 'anonymous' });

  const { incognito } = await announceWhileReading(board);

  expect(incognito).not.toBeNull();
});

it('WRK-04 AK17: should show no pointer while the round cannot be read, and show it afterwards', async () => {
  const { board, moderating, writing } = await shownRound({ names: 'anonymous' });

  const early = await withUnreadableRounds(async (untilTried) => {
    endIncognito();
    await untilTried();
    writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 44.25, y: 1 } } });
    await untilSentBefore(moderating, jonas, board);
    return JSON.stringify(moderating.messages);
  });
  await pointUntilSeen(writing, moderating, { ...nothing, pointer: { x: 45.25, y: 1 } });

  expect(early).not.toContain('44.25');
});

interface Pointing {
  readonly board: Id;
  readonly moderating: LiveConnection;
  readonly writing: LiveConnection;
}

/** On a board without a round, with somebody whose pointer the other one already sees. */
async function pointing(x: number): Promise<Pointing> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const [moderating, writing] = [await join(aylin, board), await join(jonas, board)];
  // Together with the arrival, the pointer would be no change.
  await untilSentBefore(moderating, jonas, board);
  await pointUntilSeen(writing, moderating, { ...nothing, pointer: { x, y: 1 } });
  return { board, moderating, writing };
}

it('WRK-04 AK15: with a round that cannot be read before it begins should show no pointer', async () => {
  const { board, moderating, writing } = await pointing(32.25);

  await announceUnheard(board);
  const early = await withUnreadableRounds(async (untilTried) => {
    // Any earlier, an instance could still learn of the round in time.
    await changeUnheard(board);
    await untilTried();
    advance(announcementMs);
    writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 33.25, y: 1 } } });
    await untilSentBefore(moderating, jonas, board);
    return JSON.stringify(moderating.messages);
  });

  expect(early).toContain('32.25');
  expect(early).not.toContain('33.25');
});

describe('with a look at the rounds that takes very long', () => {
  async function untilTold(
    connection: LiveConnection,
    isWanted: (presence: Presence) => boolean,
  ): Promise<void> {
    await connection.next('presence', ({ changed }) =>
      changed.some(({ presence }) => isWanted(presence)),
    );
  }
  const isResting = ({ pointer }: Presence): boolean => pointer === null;

  it('WRK-04 AK15: should show no pointer once a round begins meanwhile', async () => {
    const { board, moderating, writing } = await pointing(35.25);
    await announceUnheard(board);

    await withLockedRounds(async () => {
      await changeUnheard(board);
      // Longer than any announcement, so whoever has not gone quiet by then never does in time.
      await Promise.race([untilTold(moderating, isResting), pause(8_000)]);
      advance(announcementMs);
      writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 36.25, y: 1 } } });
      // Comes after the pointer and is shown even now.
      writing.send({ type: 'hand', isRaised: true });
      await untilTold(moderating, ({ handRaisedAt }) => handRaisedAt !== undefined);
    });

    expect(JSON.stringify(moderating.messages)).not.toContain('36.25');
  });

  it('should show pointers again afterwards if there is no round', async () => {
    const { board, moderating, writing } = await pointing(35.25);

    await withLockedRounds(async () => {
      await changeUnheard(board);
      await untilTold(moderating, isResting);
    });

    await pointUntilSeen(writing, moderating, { ...nothing, pointer: { x: 37.25, y: 1 } });
    expect(JSON.stringify(moderating.messages)).toContain('37.25');
  });
});

it('WRK-04 AK15: with one look at the rounds over and a later one that takes very long should show no pointer', async () => {
  const { board, moderating, writing } = await pointing(38.25);
  const untilLate = async (): Promise<void> => {
    await moderating.next('presence', ({ changed }) =>
      changed.some(({ presence }) => presence.pointer === null),
    );
    // By then, the time of the second look has run out as well, however late it was asked for.
    await pause(2_500);
  };

  await withLaterLookLocked(board, untilLate, async () => {
    writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 39.25, y: 1 } } });
    // Comes after the pointer and is shown even now.
    writing.send({ type: 'hand', isRaised: true });
    await moderating.next('presence', ({ changed }) =>
      changed.some(({ presence }) => presence.handRaisedAt !== undefined),
    );
  });

  expect(JSON.stringify(moderating.messages)).not.toContain('39.25');
});

it('with no round, but nobody able to tell for a while, should show pointers again afterwards', async () => {
  const { board, moderating, writing } = await pointing(32.25);

  await withUnreadableRounds(async (untilTried) => {
    await changeUnheard(board);
    await untilTried();
  });

  await pointUntilSeen(writing, moderating, { ...nothing, pointer: { x: 34.25, y: 1 } });
  expect(JSON.stringify(moderating.messages)).toContain('34.25');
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
  'NOT-09 AK4: with names %s should give no note from a personal pad until Incognito has ended',
  async (names) => {
    const { moderating, writing } = await shownRound({ names });
    const { take } = await padOn(moderating, writing, accountOf('jonas'));

    const during = await take();
    endIncognito();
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
