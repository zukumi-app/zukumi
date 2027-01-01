import { randomUUID } from 'node:crypto';
import { kinds, type BoardObject, type Id, type Operation, type Presence } from '@zukumi/model';
import {
  problemSchema,
  readingMs,
  voteInfoSchema,
  type RoundSettings,
} from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { transaction } from './support/changes.ts';
import { hiddenNote, startRound, wholeView } from './support/rounds.ts';
import { accountOf } from './support/server.ts';
import { askThread, saying } from './support/talk.ts';
import {
  addOpenNote,
  advance,
  announcementMs,
  aylin,
  center,
  emil,
  endIncognito,
  join,
  jonas,
  nothing,
  objectOn,
  patience,
  pointUntilSeen,
  prepareTests,
  shiftReveal,
  shownRound,
  stateFor,
  submit,
  untilSentBefore,
} from './incognito-setup.ts';

prepareTests();

const hour = 60 * 60_000;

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

it('WRK-04 AK15, WRK-06 AK5: with the notes shown should let everybody vote before the mode has ended', async () => {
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

it('ZUS-12 AK4: with the laser pointer used should tell nobody until the mode has ended', async () => {
  const { board, moderating, writing } = await shownRound();
  const pointing = (x: number): Presence => ({ ...nothing, pointer: { x, y: 1 }, laser: true });
  writing.send({ type: 'presence', presence: pointing(77.25) });
  await untilSentBefore(moderating, jonas, board);
  const before = JSON.stringify(moderating.messages);

  endIncognito();
  await pointUntilSeen(writing, moderating, pointing(88.5));

  // Afterwards it arrives, so the test would notice it before.
  expect(JSON.stringify(moderating.messages)).toContain('laser');
  expect(before).not.toContain('laser');
  expect(JSON.stringify(moderating.messages)).not.toContain('77.25');
});

it('WRK-04 AK14: with the mode over should show the next movement and nothing from before', async () => {
  const { moderating, writing } = await shownRound();
  writing.send({ type: 'presence', presence: { ...nothing, pointer: { x: 77.25, y: 1 } } });

  endIncognito();
  await pointUntilSeen(writing, moderating, { ...nothing, pointer: { x: 88.5, y: 1 } });

  expect(JSON.stringify(moderating.messages)).not.toContain('77.25');
});

it('WRK-04 AK14: with somebody coming shortly after the reveal and somebody after the mode should tell both nothing from the round', async () => {
  const { board, moderating, writing } = await shownRound();
  const presence = { ...nothing, pointer: { x: 77.25, y: 1 }, selection: [randomUUID()] };
  writing.send({ type: 'presence', presence });
  const reloaded = await join(emil, board);

  endIncognito();
  const late = await join(emil, board);
  const before = JSON.stringify([reloaded.messages, late.messages]);
  await pointUntilSeen(writing, moderating, { ...nothing, pointer: { x: 88.5, y: 1 } });

  await reloaded.next('presence', ({ changed }) =>
    changed.some((person) => person.presence.pointer?.x === 88.5),
  );
  const heard = JSON.stringify([reloaded.messages, late.messages]);
  expect(before).not.toContain('88.5');
  expect(heard).not.toContain('77.25');
  expect(heard).not.toContain(presence.selection[0]);
});

it('WRK-04 AK14: with somebody working on a note without a name after the mode should tell nobody', async () => {
  const { moderating, writing } = await shownRound({ names: 'withheld' });
  const nameless = await addOpenNote(writing);
  endIncognito();
  const named = await addOpenNote(writing);
  const moving = { objects: [nameless], dx: 1, dy: 1 };
  const pointer = { x: 88.5, y: 1 };

  await pointUntilSeen(writing, moderating, {
    ...{ pointer, moving, writing: nameless, selection: [nameless, named] },
  });

  const shown = moderating
    .of('presence')
    .flatMap(({ changed }) => changed.map(({ presence }) => presence))
    .filter((presence) => presence.pointer?.x === pointer.x);
  expect(shown).toContainEqual({ pointer, moving: null, writing: null, selection: [named] });
  expect(JSON.stringify(shown)).not.toContain(nameless);
});

/** What is done to the note, each time with the kind it has on the board afterwards. */
type Steps = readonly (readonly [Operation, BoardObject['kind'] | undefined])[];

it.each<[string, (note: Id) => Steps]>([
  [
    'deleted and brought back',
    (object) => [
      [{ op: 'delete', object }, undefined],
      [{ op: 'restore', object }, 'note'],
    ],
  ],
  ['turned into a card', (object) => [[{ op: 'convert', object, kind: 'card' }, 'card']]],
])(
  'WRK-04 AK14: with a note without a name %s after the mode should tell nobody who works on it',
  async (_change, stepsFor) => {
    const { board, moderating, writing } = await shownRound({ names: 'anonymous' });
    const nameless = await addOpenNote(writing);
    endIncognito();
    for (const [operation, kind] of stepsFor(nameless)) {
      const result = await submit(writing, transaction(operation));
      expect(result).toMatchObject({ status: 'accepted', overruled: [] });
      await expect.poll(async () => (await objectOn(board, nameless))?.kind, patience).toBe(kind);
    }

    await pointUntilSeen(writing, moderating, {
      ...{ pointer: { x: 88.5, y: 1 }, moving: null, writing: nameless, selection: [nameless] },
    });

    const late = await join(emil, board);
    const heard = [...moderating.of('presence'), ...late.of('welcome')];
    expect(JSON.stringify(heard)).toContain('88.5');
    expect(JSON.stringify(heard)).not.toContain(nameless);
  },
);

it.each(['withheld', 'anonymous'] as const)(
  'WRK-04 AK15: with names %s and a note from the time after the reveal arriving late should leave out the name only there',
  async (names) => {
    const { board, round, writing } = await shownRound({ names });
    endIncognito();
    await shiftReveal(round, '23 hours 59 minutes');

    const late = await addOpenNote(writing, round);
    const later = await addOpenNote(writing);

    expect(await objectOn(board, late)).toMatchObject({ props: { author: null } });
    expect(await objectOn(board, later)).toMatchObject({ props: { author: accountOf('jonas') } });
  },
);

it('WRK-04 AK15: with a note arriving a day after a round without names should refuse it instead of naming somebody', async () => {
  const { round, writing } = await shownRound({ names: 'withheld' });
  endIncognito();
  await shiftReveal(round, '24 hours');

  const added = addOpenNote(writing, round);

  await expect(added).rejects.toThrow('The note was refused');
});

it('WRK-04 AK15: with the round of another board given should refuse the note', async () => {
  const { round } = await shownRound({ names: 'withheld' });
  const { writing } = await shownRound({ names: 'shown' });
  endIncognito();

  const added = addOpenNote(writing, round);

  await expect(added).rejects.toThrow('The note was refused');
});

it('WRK-06 AK4: with a hidden note arriving after the mode should still take it, without a name', async () => {
  const { board, round } = await shownRound({ names: 'withheld' });
  endIncognito();
  const { id, place, look, content } = hiddenNote(round);

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds/${round}/late`, {
    body: { id, place, look, content },
  });

  expect(status).toBe(204);
  expect(await objectOn(board, id)).toMatchObject({ props: { author: null } });
});

it('WRK-04 AK2: with the notes still hidden should not end by itself', async () => {
  const board = await aylin.createBoard();
  await startRound(aylin, board);

  advance(announcementMs + hour);

  expect((await stateFor(aylin, board)).incognito).toMatchObject({ endsAt: null });
});

it('WRK-04 AK16: with nobody doing anything should end once everybody has had time to read', async () => {
  const { board } = await shownRound();
  advance(readingMs - 1);
  const before = (await stateFor(aylin, board)).incognito;

  advance(1);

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
    const { board, writing } = await shownRound({ names });

    const during = await addOpenNote(writing);
    endIncognito();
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

it('WRK-04 AK15: with the notes shown should refuse comments and reactions until the mode has ended', async () => {
  const { board, writing } = await shownRound();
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
  endIncognito();
  const after = [
    await askThread(jonas, board, saying('Whose?')),
    await react('PUT'),
    await react('GET'),
  ];

  expect(during.map(codeOf)).toEqual(['round_running', 'round_running', 'round_running']);
  expect(after.map(({ status }) => status < 300)).toEqual([true, true, true]);
});
