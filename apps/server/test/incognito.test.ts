import { randomUUID } from 'node:crypto';
import { kinds, type Presence } from '@zukumi/model';
import {
  problemSchema,
  voteInfoSchema,
  workshopStateSchema,
  type RoundSettings,
} from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { transaction } from './support/changes.ts';
import { startRound, wholeView } from './support/rounds.ts';
import { accountOf } from './support/server.ts';
import { askThread, saying } from './support/talk.ts';
import {
  addOpenNote,
  advance,
  announcementMs,
  aylin,
  center,
  emil,
  join,
  jonas,
  nothing,
  objectOn,
  prepareTests,
  shownRound,
  signInAgain,
  stateFor,
  turnOff,
  untilSentBefore,
} from './incognito-setup.ts';

prepareTests();

const minute = 60_000;

const day = 24 * 60 * minute;

function codeOf({ body }: { readonly body: unknown }): string {
  return problemSchema.parse(body).code;
}

it('WRK-04 AK12: with a round started should keep the point of the pointers for everybody, also after the reveal', async () => {
  const { board, round } = await shownRound();

  const states = [await stateFor(aylin, board), await stateFor(emil, board)];

  expect(states.map(({ incognito }) => incognito)).toMatchObject([
    { round, center },
    { round, center },
  ]);
  expect(states[0]?.round).toBeNull();
});

it('WRK-04 AK12: with the person who has started it moving on and handing over should keep the point', async () => {
  const { board, round, moderating } = await shownRound();
  const view = { center: { x: 9_000, y: 9_000 }, zoom: 1 };
  moderating.send({ type: 'presence', presence: { ...nothing, view } });

  const { status } = await aylin.request('PUT', `/api/boards/${board}/workshop/moderator`, {
    body: { person: accountOf('jonas') },
  });

  const { incognito, moderator } = await stateFor(emil, board);
  expect(status).toBe(200);
  expect(moderator).toMatchObject({ person: { id: accountOf('jonas') } });
  expect(incognito).toMatchObject({ round, center });
});

it('WRK-04 AK14: with the moderator calling everybody should still bring them there', async () => {
  const { moderating, writing } = await shownRound();
  const view = { center: { x: 7, y: 8 }, zoom: 1 };

  moderating.send({ type: 'summon', view });

  expect(await writing.next('summoned')).toMatchObject({ view });
});

it('WRK-04 AK15, WRK-06 AK5: with the notes shown should let everybody vote before the mode is off', async () => {
  const { board, writing } = await shownRound();
  const note = await addOpenNote(writing);
  const path = `/api/boards/${board}/votes`;
  const settings = { question: 'Which first?', perPerson: 3, perObject: 1, guestsMayVote: true };

  const { status, body } = await aylin.request('POST', path, {
    body: { ...settings, frame: null, durationMs: null, endsAt: null },
  });

  const { id: vote } = voteInfoSchema.parse(body);
  const given = await jonas.request('PUT', `${path}/${vote}/choices/${note}`, {
    body: { votes: 1 },
  });
  expect([status, given.status < 300]).toEqual([201, true]);
  expect((await stateFor(aylin, board)).incognito).not.toBeNull();
});

it('WRK-04 AK12: with a point outside of any board should refuse the start', async () => {
  const board = await aylin.createBoard();

  const { status } = await aylin.request('POST', `/api/boards/${board}/rounds`, {
    body: { ...wholeView, center: { x: 1e12, y: 0 } },
  });

  expect(status).toBe(400);
});

it('WRK-04 AK5: with the notes shown should still tell nobody who points, selects or writes where', async () => {
  const { board, moderating, writing } = await shownRound();
  const presence = { ...nothing, pointer: { x: 77.25, y: 1 }, selection: [randomUUID()] };

  writing.send({ type: 'presence', presence });

  await untilSentBefore(moderating, jonas, board);
  expect(JSON.stringify(moderating.messages)).not.toContain('77.25');
  expect(JSON.stringify(moderating.messages)).not.toContain(presence.selection[0]);
});

it('ZUS-12 AK4: with the laser pointer used should tell nobody until the mode is turned off', async () => {
  const { board, round, moderating, writing } = await shownRound();
  const pointing = (x: number): Presence => ({ ...nothing, pointer: { x, y: 1 }, laser: true });
  writing.send({ type: 'presence', presence: pointing(77.25) });
  await untilSentBefore(moderating, jonas, board);
  const before = JSON.stringify(moderating.messages);

  await turnOff(aylin, board, round);
  await writing.next('workshop', ({ state }) => state.incognito === null);
  writing.send({ type: 'presence', presence: pointing(88.5) });

  // Afterwards it arrives, so the test would notice it before.
  await moderating.next('presence', ({ changed }) =>
    changed.some(({ presence }) => presence.pointer?.x === 88.5 && presence.laser === true),
  );
  expect(before).not.toContain('laser');
  expect(JSON.stringify(moderating.messages)).not.toContain('77.25');
});

it('WRK-04 AK14: with the mode turned off should show the next movement and nothing from before', async () => {
  const { board, round, moderating, writing } = await shownRound();
  writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 77.25, y: 1 } } });

  const { status, body } = await turnOff(aylin, board, round);
  await writing.next('workshop', ({ state }) => state.incognito === null);
  writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 88.5, y: 1 } } });

  await moderating.next('presence', ({ changed }) =>
    changed.some(({ presence }) => presence.pointer?.x === 88.5),
  );
  expect(status).toBe(200);
  expect(workshopStateSchema.parse(body).incognito).toBeNull();
  expect(JSON.stringify(moderating.messages)).not.toContain('77.25');
});

it('WRK-04 AK16: with somebody turning it off who may moderate but does not should work, with others not', async () => {
  const { board, round } = await shownRound();

  const refused = await turnOff(emil, board, round);
  const { status } = await turnOff(jonas, board, round);

  expect([refused.status, status]).toEqual([403, 200]);
});

it('WRK-04 AK2: with the notes still hidden should not turn the mode off', async () => {
  const board = await aylin.createBoard();
  const { id: round } = await startRound(aylin, board);
  advance(announcementMs);

  const answer = await turnOff(aylin, board, round);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'round_running']);
  expect((await stateFor(aylin, board)).incognito).not.toBeNull();
});

it('WRK-04 AK16: with nobody turning it off should end a day after the reveal', async () => {
  const { board } = await shownRound();
  advance(day - minute);
  await signInAgain();
  const [moderating, writing] = [await join(aylin, board), await join(jonas, board)];
  const before = (await stateFor(aylin, board)).incognito;

  advance(minute);

  await writing.next('workshop', ({ state }) => state.incognito === null);
  writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 99.5, y: 1 } } });
  await moderating.next('presence', ({ changed }) =>
    changed.some(({ presence }) => presence.pointer?.x === 99.5),
  );
  expect(before).not.toBeNull();
  expect((await stateFor(aylin, board)).incognito).toBeNull();
});

it.each<[RoundSettings['names'], string | null]>([
  ['shown', accountOf('jonas')],
  ['withheld', null],
  ['anonymous', null],
])(
  'WRK-04 AK15: with names %s and a note made after the reveal should follow the same rule',
  async (names, author) => {
    const { board, round, writing } = await shownRound({ names });

    const during = await addOpenNote(writing);
    await turnOff(aylin, board, round);
    const later = await addOpenNote(await join(jonas, board));

    expect(await objectOn(board, during)).toMatchObject({ props: { author } });
    expect(await objectOn(board, later)).toMatchObject({ props: { author: accountOf('jonas') } });
  },
);

it('WRK-05 AK3: with a shape turned into a note after an anonymous round should keep no author', async () => {
  const { board, writing } = await shownRound({ names: 'anonymous' });
  const object = randomUUID();
  const props = { ...kinds.shape.defaults(), x: 0, y: 0, order: 'V00000' };

  writing.send({
    type: 'transactions',
    transactions: [
      transaction(
        { op: 'create', object, kind: 'shape', props },
        { op: 'convert', object, kind: 'note' },
      ),
    ],
  });

  await writing.next('results');
  expect(await objectOn(board, object)).toMatchObject({ kind: 'note', props: { author: null } });
});

it('WRK-04 AK15: with the notes shown should refuse comments and reactions until the mode is off', async () => {
  const { board, round, writing } = await shownRound();
  const note = await addOpenNote(writing);
  const react = (method: string) =>
    jonas.request(
      method,
      `/api/boards/${board}/reactions/${note}`,
      method === 'PUT' ? { body: { emoji: 'heart' } } : {},
    );

  const during = [
    await askThread(jonas, board, saying('Whose?')),
    await react('PUT'),
    await react('GET'),
  ];
  await turnOff(aylin, board, round);
  const after = [
    await askThread(jonas, board, saying('Whose?')),
    await react('PUT'),
    await react('GET'),
  ];

  expect(during.map(codeOf)).toEqual(['round_running', 'round_running', 'round_running']);
  expect(after.map(({ status }) => status < 300)).toEqual([true, true, true]);
});
