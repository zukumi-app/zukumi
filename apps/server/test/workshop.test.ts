import { randomUUID } from 'node:crypto';
import {
  kinds,
  presenterNoteSchema,
  problemSchema,
  restOf,
  workshopStateSchema,
  type AgendaStep,
  type Id,
  type Operation,
  type WorkshopState,
} from '@zukumi/model';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Answer, Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { queueBehindLock } from './support/locks.ts';
import { beginRound } from './support/running-round.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const minute = 60_000;
let server: TestServer;
/** Owns the boards. */
let aylin: Client;
let jonas: Client;
let mira: Client;
/** Has the role of a guest. */
let lotte: Client;
let emil: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas, mira, lotte, emil] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('jonas'),
    server.signIn('mira'),
    server.signIn('lotte'),
    server.signIn('emil'),
  ]);
});

afterAll(async () => {
  await server.close();
});

/** Two people and a guest may edit, one may only view. */
async function openBoard(): Promise<Id> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('mira'), 'edit');
  await aylin.share(board, accountOf('lotte'), 'edit');
  await aylin.share(board, accountOf('emil'), 'view');
  return board;
}

function send(
  client: Client,
  board: Id,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Answer> {
  return client.request(method, `/api/boards/${board}/workshop${path}`, {
    headers,
    ...(body !== undefined && { body }),
  });
}

function stateFor(client: Client, board: Id): Promise<WorkshopState> {
  return client.get(`/api/boards/${board}/workshop`, workshopStateSchema);
}

function startTimer(client: Client, board: Id, durationMs = 5 * minute): Promise<Answer> {
  return send(client, board, 'PUT', '/timer', { durationMs });
}

function restIn({ timer, serverTime }: WorkshopState): number | null {
  if (timer === null) throw new Error('There is no timer');
  return restOf(timer, Date.parse(serverTime));
}

function codeOf({ body }: Answer): string {
  return problemSchema.parse(body).code;
}

function step(changes: Partial<AgendaStep> = {}): AgendaStep {
  return {
    id: randomUUID(),
    brief: 'Collect ideas',
    frame: null,
    durationMs: 3 * minute,
    tools: null,
    activity: { type: 'open' },
    ...changes,
  };
}

async function prepareAgenda(board: Id, steps: readonly AgendaStep[]): Promise<Answer> {
  const { version } = await stateFor(aylin, board);
  return send(aylin, board, 'PUT', '/agenda', { steps }, { 'if-match': `"${String(version)}"` });
}

// Who moderates

it('with a board nobody has moderated yet should show an empty workshop', async () => {
  const board = await openBoard();

  const state = await stateFor(emil, board);

  expect(state).toMatchObject({
    version: 0,
    moderator: null,
    facilitators: { mode: 'editors', named: [] },
    isOpenForEditing: false,
    brief: null,
    timer: null,
    agenda: { current: null, steps: [] },
    turns: null,
  });
});

it('WRK-01 AK4: with a started timer should make the person the moderator', async () => {
  const board = await openBoard();

  await startTimer(jonas, board);

  const { moderator } = await stateFor(emil, board);
  expect(moderator).toMatchObject({ person: { id: accountOf('jonas') }, isAway: false });
});

it.each([
  ['somebody else who may edit', () => mira, 403],
  ['the moderator', () => jonas, 200],
  ['the owner of the board', () => aylin, 200],
])(
  'WRK-01 AK4: with a moderator on the board should answer %s with %s',
  async (_case, who, status) => {
    const board = await openBoard();
    await startTimer(jonas, board);

    const answer = await send(who(), board, 'POST', '/time', { change: 'pause' });

    expect(answer.status).toBe(status);
  },
);

it('WRK-01 AK4: with the agenda begun should make the person the moderator', async () => {
  const board = await openBoard();
  await prepareAgenda(board, [step()]);

  await send(jonas, board, 'POST', '/agenda/next', { from: null });

  const { moderator } = await stateFor(emil, board);
  expect(moderator).toMatchObject({ person: { id: accountOf('jonas') }, isAway: false });
});

it.each([
  ['go on to the next step', '/agenda/next'],
  ['finish the workshop', '/finish'],
])('WRK-01 AK4: with a moderator on the board should let nobody else %s', async (_case, path) => {
  const board = await openBoard();
  const [first, second] = [step(), step()];
  await prepareAgenda(board, [first, second]);
  await send(jonas, board, 'POST', '/agenda/next', { from: null });

  const answer = await send(
    mira,
    board,
    'POST',
    path,
    path === '/finish' ? undefined : { from: first.id },
  );

  const { agenda, moderator } = await stateFor(emil, board);
  expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
  expect(agenda.current).toBe(first.id);
  expect(moderator?.person.id).toBe(accountOf('jonas'));
});

it('WRK-01 AK4: with the owner stepping in should leave the moderator in charge', async () => {
  const board = await openBoard();
  await startTimer(jonas, board);

  await send(aylin, board, 'POST', '/time', { change: 'pause' });

  const { moderator } = await stateFor(aylin, board);
  expect(moderator?.person.id).toBe(accountOf('jonas'));
});

it.each<[string, (board: Id) => Promise<unknown>]>([
  ['a lower right', (board) => aylin.share(board, accountOf('jonas'), 'comment')],
  [
    'no access',
    (board) => aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`),
  ],
  [
    'somebody else named instead',
    (board) =>
      send(aylin, board, 'PUT', '/facilitators', { mode: 'named', named: [accountOf('mira')] }),
  ],
])(
  'WRK-01 AK3: with %s for the moderator should let others take over at once',
  async (_case, withdraw) => {
    const board = await openBoard();
    await startTimer(jonas, board);

    await withdraw(board);

    const before = await stateFor(mira, board);
    const { status } = await send(mira, board, 'POST', '/time', { change: 'pause' });
    expect(before.moderator).toMatchObject({ person: { id: accountOf('jonas') }, isAway: true });
    expect(status).toBe(200);
    expect((await stateFor(mira, board)).moderator).toMatchObject({
      person: { id: accountOf('mira') },
      isAway: false,
    });
  },
);

it('WRK-01 AK1: with a guest who is not named should refuse to let them moderate', async () => {
  const board = await openBoard();

  const { status } = await startTimer(lotte, board);

  expect(status).toBe(403);
});

it('WRK-01 AK1: with a named guest should let them moderate', async () => {
  const board = await openBoard();
  await send(aylin, board, 'PUT', '/facilitators', {
    mode: 'editors',
    named: [accountOf('lotte')],
  });

  const { status } = await startTimer(lotte, board);

  expect(status).toBe(200);
});

it('WRK-01 AK1: with moderation for named people only should refuse other editors', async () => {
  const board = await openBoard();
  await send(aylin, board, 'PUT', '/facilitators', { mode: 'named', named: [accountOf('mira')] });

  const [refused, allowed] = [await startTimer(jonas, board), await startTimer(mira, board)];

  expect([refused.status, allowed.status]).toEqual([403, 200]);
});

it('with an editor should not let them choose who moderates', async () => {
  const board = await openBoard();

  const { status } = await send(jonas, board, 'PUT', '/facilitators', { mode: 'named', named: [] });

  expect(status).toBe(403);
});

it.each([
  ['a facilitator', '/facilitators', (id: Id) => ({ mode: 'editors', named: [id] }), 'PUT'],
  ['the next moderator', '/moderator', (id: Id) => ({ person: id }), 'PUT'],
  ['part of the turns', '', (id: Id) => ({ turns: { people: [id], position: 0 } }), 'PATCH'],
])('with somebody from outside as %s should refuse it', async (_case, path, bodyFor, method) => {
  const board = await aylin.createBoard();

  const { status } = await send(aylin, board, method, path, bodyFor(accountOf('emil')));

  expect(status).toBe(400);
});

it('WRK-01 AK3: with the moderation handed over should give up control', async () => {
  const board = await openBoard();
  await startTimer(jonas, board);
  await send(jonas, board, 'PUT', '/moderator', { person: accountOf('mira') });

  const [before, now] = [
    await send(jonas, board, 'POST', '/time', { change: 'pause' }),
    await send(mira, board, 'POST', '/time', { change: 'pause' }),
  ];

  expect([before.status, now.status]).toEqual([403, 200]);
});

it('with somebody who may only view should not make them the moderator', async () => {
  const board = await openBoard();

  const { status } = await send(jonas, board, 'PUT', '/moderator', { person: accountOf('emil') });

  expect(status).toBe(400);
});

it('WRK-01 AK3: with the moderator away for two minutes should let somebody else take over', async () => {
  const board = await openBoard();
  await startTimer(jonas, board, 10 * minute);
  server.advanceTime(2 * minute + 1);

  const { status } = await send(mira, board, 'PUT', '/moderator', { person: accountOf('mira') });

  const state = await stateFor(emil, board);
  expect(status).toBe(200);
  expect(state.moderator).toMatchObject({ person: { id: accountOf('mira') }, isAway: false });
  expect(restIn(state)).toBeLessThan(8 * minute);
  expect(restIn(state)).toBeGreaterThan(7 * minute);
});

it('WRK-01 AK3: with the moderator away should tell everybody', async () => {
  const board = await openBoard();
  await startTimer(jonas, board);
  server.advanceTime(2 * minute + 1);

  const { moderator } = await stateFor(emil, board);

  expect(moderator?.isAway).toBe(true);
});

// Timer

it('WRK-03 AK2: with a running timer should tell everybody the same end', async () => {
  const board = await openBoard();
  await startTimer(jonas, board, 5 * minute);

  const [one, other] = await Promise.all([stateFor(jonas, board), stateFor(emil, board)]);

  expect(one.timer).toEqual(other.timer);
  expect(one.timer).toMatchObject({ durationMs: 5 * minute, remainingMs: null });
  expect(restIn(one)).toBeGreaterThan(4 * minute);
});

it('WRK-03 AK1: with a paused timer should keep the rest until it goes on', async () => {
  const board = await openBoard();
  await startTimer(jonas, board, 5 * minute);
  await send(jonas, board, 'POST', '/time', { change: 'pause' });
  const paused = await stateFor(jonas, board);
  server.advanceTime(minute);

  await send(jonas, board, 'POST', '/time', { change: 'resume' });

  const resumed = await stateFor(jonas, board);
  expect(paused.timer?.endsAt).toBeNull();
  expect(restIn(resumed)).toBeLessThanOrEqual(restIn(paused) ?? 0);
  expect(restIn(resumed)).toBeGreaterThan(4 * minute);
});

it.each([
  ['add_minute', 5 * minute, 6 * minute],
  ['add_five_minutes', 9 * minute, 10 * minute],
  ['end', -1, 0],
])('WRK-03 AK1: with "%s" should change the time for everybody', async (change, above, most) => {
  const board = await openBoard();
  await startTimer(jonas, board, 5 * minute);

  await send(jonas, board, 'POST', '/time', { change });

  const rest = restIn(await stateFor(emil, board));
  expect(rest).toBeGreaterThan(above);
  expect(rest).toBeLessThanOrEqual(most);
});

it('with no timer should say that there is nothing to pause', async () => {
  const board = await openBoard();

  const answer = await send(jonas, board, 'POST', '/time', { change: 'pause' });

  expect(answer.status).toBe(409);
  expect(codeOf(answer)).toBe('nothing_running');
});

it('with the timer removed should show none', async () => {
  const board = await openBoard();
  await startTimer(jonas, board);

  await send(jonas, board, 'DELETE', '/timer');

  expect((await stateFor(emil, board)).timer).toBeNull();
});

// Brief, turns, presentation

it('WRK-02 AK1, AK2: with a brief and tools should show both to everybody', async () => {
  const board = await openBoard();

  await send(jonas, board, 'PATCH', '', { brief: ' One idea per note ', tools: ['note'] });

  expect(await stateFor(emil, board)).toMatchObject({
    brief: 'One idea per note',
    tools: ['note'],
  });
});

it('WRK-10 AK3: with an order of turns should show who is next, and end it again', async () => {
  const board = await openBoard();
  const people = [accountOf('mira'), accountOf('jonas')];
  await send(jonas, board, 'PATCH', '', { turns: { people, position: 1 } });
  const { turns } = await stateFor(emil, board);

  await send(jonas, board, 'PATCH', '', { turns: null });

  expect(turns?.people.map(({ id }) => id)).toEqual(people);
  expect(turns?.position).toBe(1);
  expect((await stateFor(emil, board)).turns).toBeNull();
});

it('WRK-11 AK1: with a frame shown should name the person who presents', async () => {
  const board = await openBoard();
  const frame = randomUUID();

  await send(jonas, board, 'PATCH', '', { presentation: { frame } });

  const { presentation } = await stateFor(emil, board);
  expect(presentation).toMatchObject({ frame, presenter: { id: accountOf('jonas') } });
});

it.each([
  ['turn the page', { frame: randomUUID() }],
  ['end it', null],
])('WRK-11 AK5: with somebody presenting should let nobody else %s', async (_case, wanted) => {
  const board = await openBoard();
  const frame = randomUUID();
  await send(jonas, board, 'PATCH', '', { presentation: { frame } });

  const answer = await send(aylin, board, 'PATCH', '', { presentation: wanted });

  const { presentation } = await stateFor(emil, board);
  expect([answer.status, codeOf(answer)]).toEqual([409, 'somebody_presents']);
  expect(presentation).toMatchObject({ frame, presenter: { id: accountOf('jonas') } });
});

it('WRK-11 AK5: with the presentation taken over should let only the new person go on', async () => {
  const board = await openBoard();
  const frame = randomUUID();
  await send(jonas, board, 'PATCH', '', { presentation: { frame } });

  const taken = await send(aylin, board, 'PATCH', '', { presentation: { frame, takesOver: true } });

  const former = await send(jonas, board, 'PATCH', '', { presentation: { frame: randomUUID() } });
  const { presentation } = await stateFor(emil, board);
  expect([taken.status, former.status]).toEqual([200, 409]);
  expect(presentation).toMatchObject({ frame, presenter: { id: accountOf('aylin') } });
});

it('WRK-11 AK5: with somebody presenting should let them turn the page and end it', async () => {
  const board = await openBoard();
  const next = randomUUID();
  await send(jonas, board, 'PATCH', '', { presentation: { frame: randomUUID() } });

  await send(jonas, board, 'PATCH', '', { presentation: { frame: next } });

  const { presentation } = await stateFor(emil, board);
  const { status } = await send(jonas, board, 'PATCH', '', { presentation: null });
  expect(presentation?.frame).toBe(next);
  expect(status).toBe(200);
  expect((await stateFor(emil, board)).presentation).toBeNull();
});

it('with one value changed should leave the others alone', async () => {
  const board = await openBoard();
  await send(jonas, board, 'PATCH', '', { brief: 'First', tools: ['note'] });

  await send(jonas, board, 'PATCH', '', { brief: 'Second' });

  expect(await stateFor(emil, board)).toMatchObject({ brief: 'Second', tools: ['note'] });
});

// Agenda

it('WRK-02 AK3: with the next step should set brief, tools and time together', async () => {
  const board = await openBoard();
  const steps = [step(), step({ brief: 'Look', tools: ['hand'], activity: { type: 'show' } })];
  await prepareAgenda(board, steps);
  await send(aylin, board, 'POST', '/agenda/next', { from: null });

  await send(aylin, board, 'POST', '/agenda/next', { from: steps[0]?.id });

  const state = await stateFor(emil, board);
  expect(state).toMatchObject({
    brief: 'Look',
    tools: ['hand'],
    timer: { durationMs: 3 * minute },
    agenda: { current: steps[1]?.id, steps },
  });
});

it('WRK-02 AK3: with the last step done should end the agenda', async () => {
  const board = await openBoard();
  const only = step();
  await prepareAgenda(board, [only]);
  await send(aylin, board, 'POST', '/agenda/next', { from: null });

  await send(aylin, board, 'POST', '/agenda/next', { from: only.id });

  expect(await stateFor(emil, board)).toMatchObject({
    brief: null,
    timer: null,
    agenda: { current: null, steps: [only] },
  });
});

/** Creates frames in the given order of the list, which is not the one of their creation. */
async function addFrames(board: Id): Promise<{ first: Id; second: Id }> {
  const [first, second] = [randomUUID(), randomUUID()];
  const frame = (object: Id, position: string): Operation => ({
    op: 'create',
    object,
    kind: 'frame',
    props: { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000', position },
  });
  const connection = await LiveConnection.join(aylin, board);
  connection.send({
    type: 'transactions',
    transactions: [transaction(frame(second, 'X00000'), frame(first, 'V00000'))],
  });
  const { results } = await connection.next('results');
  connection.socket.terminate();
  if (results[0]?.status !== 'accepted') throw new Error('The frames were refused');
  return { first, second };
}

it('WRK-11 AK1: with a step that presents should show its frame to everybody', async () => {
  const board = await openBoard();
  const { second } = await addFrames(board);
  await prepareAgenda(board, [step({ activity: { type: 'show' }, frame: second })]);

  await send(jonas, board, 'POST', '/agenda/next', { from: null });

  const { presentation, timer } = await stateFor(emil, board);
  expect(presentation).toMatchObject({ frame: second, presenter: { id: accountOf('jonas') } });
  expect(timer).toMatchObject({ durationMs: 3 * minute });
});

it.each([
  ['no frame', null],
  ['a frame that is gone', randomUUID()],
])(
  'WRK-11 AK1: with %s for a step that presents should begin with the first one',
  async (_case, frame) => {
    const board = await openBoard();
    const { first } = await addFrames(board);
    await prepareAgenda(board, [step({ activity: { type: 'show' }, frame })]);

    await send(jonas, board, 'POST', '/agenda/next', { from: null });

    expect((await stateFor(emil, board)).presentation).toMatchObject({ frame: first });
  },
);

it('WRK-11 AK1: with no frame on the board should go on without a presentation', async () => {
  const board = await openBoard();
  const only = step({ activity: { type: 'show' } });
  await prepareAgenda(board, [only]);

  const { status } = await send(jonas, board, 'POST', '/agenda/next', { from: null });

  const { agenda, presentation } = await stateFor(emil, board);
  expect(status).toBe(200);
  expect({ current: agenda.current, presentation }).toEqual({
    current: only.id,
    presentation: null,
  });
});

it.each([
  ['another step', [step()]],
  ['the end of the agenda', []],
])('WRK-11 AK1: with %s behind it should end the presentation', async (_case, others) => {
  const board = await openBoard();
  await addFrames(board);
  const presenting = step({ activity: { type: 'show' } });
  await prepareAgenda(board, [presenting, ...others]);
  await send(jonas, board, 'POST', '/agenda/next', { from: null });
  const during = await stateFor(emil, board);

  await send(jonas, board, 'POST', '/agenda/next', { from: presenting.id });

  expect(during.presentation).not.toBeNull();
  expect((await stateFor(emil, board)).presentation).toBeNull();
});

it('WRK-02 AK3: with two people going on at once should skip no step', async () => {
  const board = await openBoard();
  const steps = [step(), step(), step()];
  await prepareAgenda(board, steps);
  const next = (client: Client) => send(client, board, 'POST', '/agenda/next', { from: null });

  const answers = await queueBehindLock(server.database, board, [
    () => next(aylin),
    () => next(aylin),
  ]);

  const { agenda } = await stateFor(emil, board);
  expect(answers.map(({ status }) => status)).toEqual([200, 409]);
  expect(agenda.current).toBe(steps[0]?.id);
});

const hidden = {
  type: 'hidden',
  settings: {
    area: { type: 'view', rect: { x: 0, y: 0, width: 800, height: 600 } },
    names: 'shown',
    others: 'sheets',
    look: null,
  },
} as const satisfies AgendaStep['activity'];

it('WRK-02 AK3: with a hidden step should begin its round with the time of the step', async () => {
  const board = await openBoard();
  const only = step({ activity: hidden });
  await prepareAgenda(board, [only]);

  const { status } = await send(aylin, board, 'POST', '/agenda/next', {
    from: null,
    center: { x: 0, y: 0 },
  });

  const state = await stateFor(emil, board);
  expect(status).toBe(200);
  expect(state).toMatchObject({
    brief: only.brief,
    timer: null,
    agenda: { current: only.id },
    round: { ...hidden.settings, durationMs: only.durationMs, shownAt: null },
  });
});

it('WRK-02 AK3: with a hidden step in a frame that is gone should stay where it is', async () => {
  const board = await openBoard();
  const area = { type: 'frame', frame: randomUUID() } as const;
  const activity = { type: 'hidden', settings: { ...hidden.settings, area } } as const;
  await prepareAgenda(board, [step({ activity })]);

  const { status } = await send(aylin, board, 'POST', '/agenda/next', { from: null });

  const { agenda, round } = await stateFor(emil, board);
  expect(status).toBe(400);
  expect({ current: agenda.current, round }).toEqual({ current: null, round: null });
});

it('with a round running should not go on to the next step', async () => {
  const board = await openBoard();
  const [first, second] = [step({ durationMs: null }), step()];
  await prepareAgenda(board, [first, second]);
  await send(aylin, board, 'POST', '/agenda/next', { from: null });
  await beginRound(server, board);

  const answer = await send(aylin, board, 'POST', '/agenda/next', { from: first.id });

  const { agenda, round } = await stateFor(emil, board);
  expect([answer.status, codeOf(answer)]).toEqual([409, 'round_running']);
  expect(agenda.current).toBe(first.id);
  expect(round).toMatchObject({ endsAt: null, shownAt: null });
});

it('with a round running should not finish the workshop', async () => {
  const board = await openBoard();
  await startTimer(aylin, board);
  await beginRound(server, board);

  const answer = await send(aylin, board, 'POST', '/finish');

  const { moderator, timer } = await stateFor(emil, board);
  expect([answer.status, codeOf(answer)]).toEqual([409, 'round_running']);
  expect(moderator?.person.id).toBe(accountOf('aylin'));
  expect(timer).not.toBeNull();
});

it('WRK-03 AK1: with a round and a timer should add a minute to the round', async () => {
  const board = await openBoard();
  await startTimer(aylin, board);
  await beginRound(server, board, 3 * minute);
  const before = await stateFor(emil, board);

  await send(aylin, board, 'POST', '/time', { change: 'add_minute' });

  const { round, timer } = await stateFor(emil, board);
  const endOf = (each: WorkshopState['round']) => Date.parse(each?.endsAt ?? '');
  expect(endOf(round) - endOf(before.round)).toBe(minute);
  expect(timer?.endsAt).toBe(before.timer?.endsAt);
});

it('WRK-03 AK1: with a round without limit should add the minute to the timer and end the round', async () => {
  const board = await openBoard();
  await startTimer(aylin, board);
  await beginRound(server, board);
  const before = await stateFor(emil, board);

  await send(aylin, board, 'POST', '/time', { change: 'add_minute' });

  const { round, timer } = await stateFor(emil, board);
  const endOf = (each: WorkshopState['timer']) => Date.parse(each?.endsAt ?? '');
  expect(endOf(timer) - endOf(before.timer)).toBe(minute);
  expect(round?.endsAt).toBeNull();

  await send(aylin, board, 'POST', '/time', { change: 'end' });

  const after = await stateFor(emil, board);
  expect(after.round?.endsAt).not.toBeNull();
  expect(after.timer?.endsAt).toBe(timer?.endsAt);
});

it('with nothing prepared should refuse the next step', async () => {
  const board = await openBoard();

  const answer = await send(jonas, board, 'POST', '/agenda/next', { from: null });

  expect(answer.status).toBe(409);
  expect(codeOf(answer)).toBe('step_changed');
});

it('with an agenda changed by somebody else should refuse to replace it', async () => {
  const board = await openBoard();
  await prepareAgenda(board, [step()]);

  const answer = await send(jonas, board, 'PUT', '/agenda', { steps: [] }, { 'if-match': '"0"' });

  expect(answer.status).toBe(412);
  expect((await stateFor(emil, board)).agenda.steps).toHaveLength(1);
});

it('with the current step removed should be at no step', async () => {
  const board = await openBoard();
  await prepareAgenda(board, [step()]);
  await send(aylin, board, 'POST', '/agenda/next', { from: null });

  await prepareAgenda(board, [step()]);

  expect((await stateFor(emil, board)).agenda.current).toBeNull();
});

it('with the same step on two boards should keep them apart', async () => {
  const [one, other] = await Promise.all([openBoard(), openBoard()]);
  const shared = step();
  await prepareAgenda(one, [shared]);

  const { status } = await prepareAgenda(other, [{ ...shared, brief: 'Elsewhere' }]);

  expect(status).toBe(200);
  expect((await stateFor(emil, one)).agenda.steps).toEqual([shared]);
});

// Open for editing, end

it('WRK-04 AK10: with the board opened by the owner should end it after a day', async () => {
  const board = await openBoard();
  await send(aylin, board, 'PATCH', '', { isOpenForEditing: true });
  const now = await stateFor(emil, board);

  // Its own clock, because the sessions of the others would end as well. The clock here is some
  // minutes ahead already.
  const tomorrow = await startServer({ databaseUrl: server.databaseUrl });
  tomorrow.advanceTime(25 * 60 * minute);
  const later = await stateFor(await tomorrow.signIn('emil'), board);
  await tomorrow.close();

  expect(now.isOpenForEditing).toBe(true);
  expect(later.isOpenForEditing).toBe(false);
});

it('WRK-04 AK10: with a moderator without full access should refuse to open the board', async () => {
  const board = await openBoard();

  const { status } = await send(jonas, board, 'PATCH', '', { isOpenForEditing: true, brief: 'Go' });

  expect(status).toBe(403);
  expect(await stateFor(jonas, board)).toMatchObject({ version: 0, moderator: null, brief: null });
});

it('with the workshop finished should end everything but the prepared agenda', async () => {
  const board = await openBoard();
  const only = step();
  await prepareAgenda(board, [only]);
  await send(aylin, board, 'POST', '/agenda/next', { from: null });
  await send(aylin, board, 'PATCH', '', { isOpenForEditing: true });

  await send(aylin, board, 'POST', '/finish');

  expect(await stateFor(emil, board)).toMatchObject({
    moderator: null,
    isOpenForEditing: false,
    brief: null,
    timer: null,
    agenda: { current: null, steps: [only] },
  });
});

// Notes for presenting

async function change(board: Id, ...operations: Operation[]): Promise<void> {
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const [result] = await copy.submit(accountOf('aylin'), [transaction(...operations)]);
  leave();
  if (result?.status !== 'accepted') throw new Error('The board could not be prepared');
}

async function createFrame(board: Id): Promise<Id> {
  const object = randomUUID();
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000' };
  await change(board, { op: 'create', object, kind: 'frame', props });
  return object;
}

it('WRK-11 AK2: with notes for presenting should give them to nobody else', async () => {
  const board = await openBoard();
  const path = `/api/boards/${board}/workshop/presenter-notes/${await createFrame(board)}`;
  await jonas.request('PUT', path, { body: { text: 'Pause\nhere' } });

  const [own, ofOwner, ofViewer] = await Promise.all(
    [jonas, aylin, emil].map((client) => client.get(path, presenterNoteSchema)),
  );

  expect(own).toEqual({ text: 'Pause\nhere' });
  expect([ofOwner, ofViewer]).toEqual([{ text: '' }, { text: '' }]);
});

it.each([
  ['an id that nothing has', () => Promise.resolve(randomUUID())],
  [
    'a note',
    async (board: Id) => {
      const note = randomUUID();
      await change(board, newNote(note));
      return note;
    },
  ],
])('WRK-11 AK2: with %s in place of a frame should store no notes', async (_case, prepare) => {
  const board = await openBoard();
  const path = `/api/boards/${board}/workshop/presenter-notes/${await prepare(board)}`;

  const { status } = await jonas.request('PUT', path, { body: { text: 'Pause' } });

  const rows = await server.database
    .selectFrom('presenter_note')
    .select('text')
    .where('board_id', '=', board)
    .execute();
  expect(status).toBe(404);
  expect(rows).toEqual([]);
});

it('WRK-11 AK2: with the frame gone should still let people empty their note', async () => {
  const board = await openBoard();
  const frame = await createFrame(board);
  const path = `/api/boards/${board}/workshop/presenter-notes/${frame}`;
  await jonas.request('PUT', path, { body: { text: 'Draft' } });
  await change(board, { op: 'delete', object: frame });

  const { status } = await jonas.request('PUT', path, { body: { text: '' } });

  const note = await jonas.get(path, presenterNoteSchema);
  expect(status).toBe(204);
  expect(note.text).toBe('');
});

it('WRK-11 AK2: with an emptied note should store nothing', async () => {
  const board = await openBoard();
  const path = `/api/boards/${board}/workshop/presenter-notes/${await createFrame(board)}`;
  await jonas.request('PUT', path, { body: { text: 'Draft' } });

  await jonas.request('PUT', path, { body: { text: '' } });

  const rows = await server.database
    .selectFrom('presenter_note')
    .select('text')
    .where('board_id', '=', board)
    .execute();
  expect(rows).toEqual([]);
});

// Rights

const requests = {
  state: ['GET', '', undefined, 200],
  brief: ['PATCH', '', { brief: 'Go' }, 403],
  timer: ['PUT', '/timer', { durationMs: minute }, 403],
  'remove timer': ['DELETE', '/timer', undefined, 403],
  time: ['POST', '/time', { change: 'pause' }, 403],
  agenda: ['PUT', '/agenda', { steps: [] }, 403],
  'next step': ['POST', '/agenda/next', { from: null }, 403],
  moderator: ['PUT', '/moderator', { person: accountOf('emil') }, 403],
  facilitators: ['PUT', '/facilitators', { mode: 'editors', named: [] }, 403],
  finish: ['POST', '/finish', undefined, 403],
  'read a note': ['GET', `/presenter-notes/${randomUUID()}`, undefined, 200],
  'write a note': ['PUT', `/presenter-notes/${randomUUID()}`, { text: 'Mine' }, 403],
} as const;

it.each(Object.entries(requests))(
  'ZUG-11 AK1: with the request "%s" from somebody who may only view should answer as expected',
  async (_name, [method, path, body, status]) => {
    // Setting up every case would exceed the limit per person in one minute.
    server.advanceTime(minute);
    const board = await openBoard();

    const answer = await send(emil, board, method, path, body, { 'if-match': '"0"' });

    expect(answer.status).toBe(status);
  },
);

it.each(Object.entries(requests))(
  'ZUG-10 AK2: with the request "%s" and no access should answer as if there was no board',
  async (_name, [method, path, body]) => {
    // Setting up every case would exceed the limit per person in one minute.
    server.advanceTime(minute);
    const board = await aylin.createBoard();

    const answer = await send(emil, board, method, path, body, { 'if-match': '"0"' });

    expect(answer.status).toBe(404);
  },
);
