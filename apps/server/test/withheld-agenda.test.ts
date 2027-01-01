import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { workshopStateSchema, type AgendaStep, type WorkshopState } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { newNote } from './support/changes.ts';
import { idIn, type Answer, type Client } from './support/client.ts';
import { accountOf } from './support/server.ts';
import {
  first,
  aylin,
  jonas,
  emil,
  join,
  boardWithFrame,
  change,
  hide,
  waitUntilShown,
  setUp,
  prepare,
  reset,
  tearDown,
} from './support/withheld.ts';

beforeAll(setUp);

beforeEach(prepare);

afterEach(reset);

afterAll(tearDown);

const brief = 'Vote on the merger';
const question = 'Merge the teams?';

function stepsAbout(frame: Id): [AgendaStep, AgendaStep] {
  const settings = { question, perPerson: 3, perObject: 1, guestsMayVote: false };
  const step = { id: randomUUID(), durationMs: null, tools: null };
  return [
    { ...step, brief, frame, activity: { type: 'vote', settings } },
    { ...step, id: randomUUID(), brief: 'Lunch', frame: null, activity: { type: 'open' } },
  ];
}

function stateFor(client: Client, board: Id): Promise<WorkshopState> {
  return client.get(`/api/boards/${board}/workshop`, workshopStateSchema);
}

async function saveAgenda(
  client: Client,
  board: Id,
  steps: readonly AgendaStep[],
): Promise<Answer> {
  const { version } = await stateFor(client, board);
  return client.request('PUT', `/api/boards/${board}/workshop/agenda`, {
    body: { steps },
    headers: { 'if-match': `"${String(version)}"` },
  });
}

async function boardWithAgenda() {
  const { board, frame } = await boardWithFrame();
  const steps = stepsAbout(frame);
  await saveAgenda(aylin, board, steps);
  return { board, frame, steps };
}

const tells = (value: unknown) =>
  [brief, question].some((secret) => JSON.stringify(value).includes(secret));

it.each(['frames', 'objects'])(
  'WRK-13 AK2: with a frame hidden among the %s should tell only moderators what its step is about',
  async (kind) => {
    const { board, frame, steps } = await boardWithAgenda();
    const path = `/api/boards/${board}/${kind}/${frame}`;

    await aylin.request('POST', `${path}/hide`);
    const [open, full] = await Promise.all([stateFor(emil, board), stateFor(jonas, board)]);
    await aylin.request('POST', `${path}/show`);
    waitUntilShown();

    expect(tells(open)).toBe(false);
    expect(JSON.stringify(open)).not.toContain(frame);
    expect(open.agenda.steps.map(({ id }) => id)).toEqual(steps.map(({ id }) => id));
    expect(full.agenda.steps).toEqual(steps);
    expect((await stateFor(emil, board)).agenda.steps).toEqual(steps);
  },
);

it('WRK-13 AK2: with a frame hidden should tell everybody on the board only what they may know', async () => {
  const { board, frame, steps } = await boardWithAgenda();
  const [viewer, moderator] = await Promise.all([join(emil, board), join(jonas, board)]);
  const { version } = await stateFor(aylin, board);

  await hide(aylin, board, frame);

  const [toViewer, toModerator] = await Promise.all(
    [viewer, moderator].map((each) =>
      each.next('workshop', ({ state }) => state.version > version),
    ),
  );
  const late = await join(jonas, board);
  const greeting = await late.next('workshop');
  expect(tells(toViewer)).toBe(false);
  expect(toModerator?.state.agenda.steps).toEqual(steps);
  expect(greeting.state.agenda.steps).toEqual(steps);
});

it('WRK-13 AK2: with the right to moderate gained and lost should tell what fits it', async () => {
  const { board, frame, steps } = await boardWithAgenda();
  await hide(aylin, board, frame);
  const observer = await join(emil, board);
  const greeting = await observer.next('workshop');

  await aylin.share(board, accountOf('emil'), 'edit');
  await observer.next('workshop', tells);
  const known = observer.of('workshop').length;
  await aylin.share(board, accountOf('emil'), 'view');
  const after = await observer.until('the agenda without contents', () =>
    observer
      .of('workshop')
      .slice(known)
      .find((message) => !tells(message)),
  );

  expect(tells(greeting)).toBe(false);
  expect(after.state.agenda.steps).toHaveLength(steps.length);
});

it('WRK-13 AK2: with the right to moderate lost while away should not greet with the contents', async () => {
  const { board, frame } = await boardWithAgenda();
  await hide(aylin, board, frame);
  await aylin.share(board, accountOf('emil'), 'edit');
  // Keeps the board open on the same instance.
  await join(jonas, board);
  const before = await join(emil, board);
  const greeting = await before.next('workshop');
  before.socket.terminate();
  await aylin.share(board, accountOf('emil'), 'view');

  const back = await join(emil, board);

  await back.next('workshop');
  expect(tells(greeting)).toBe(true);
  expect(tells(back.of('workshop'))).toBe(false);
});

it('with an agenda saved by somebody who has not seen the contents yet should lose none', async () => {
  const { board, frame, steps } = await boardWithAgenda();
  await hide(aylin, board, frame);
  const { agenda } = await stateFor(emil, board);
  await aylin.share(board, accountOf('emil'), 'edit');

  const { status } = await saveAgenda(emil, board, agenda.steps.toReversed());

  expect(status).toBe(200);
  expect((await stateFor(aylin, board)).agenda.steps).toEqual(steps.toReversed());
});

it('WRK-13 AK2: with a frame hidden should take no step about it into copies and templates', async () => {
  const { board, frame } = await boardWithAgenda();
  // A template needs something that everybody may see.
  await change(aylin, board, newNote(randomUUID(), { x: 2_000 }));
  await hide(aylin, board, frame);
  const headers = () => ({ 'idempotency-key': randomUUID() });

  const copy = await aylin.request('POST', `/api/boards/${board}/copies`, {
    headers: headers(),
    body: { name: 'Copy', withVoteResults: false },
  });
  const template = await aylin.request('POST', '/api/own-templates', {
    headers: headers(),
    body: { board, frame: null, name: 'Template', audience: { type: 'personal' } },
  });

  const { agenda } = await stateFor(aylin, idIn(copy));
  const { steps } = await first.database
    .selectFrom('template')
    .select('steps')
    .where('id', '=', idIn(template))
    .executeTakeFirstOrThrow();
  expect(agenda.steps.map((step) => step.brief)).toEqual(['Lunch']);
  expect(steps.map((step) => step.brief)).toEqual(['Lunch']);
});
