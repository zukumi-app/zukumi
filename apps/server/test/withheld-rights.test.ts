import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { BoardAccess } from '../src/access/board-access.ts';
import type { Database } from '../src/database/database.ts';
import { DATABASE } from '../src/tokens.ts';
import { newNote } from './support/changes.ts';
import { idIn } from './support/client.ts';
import { accountOf } from './support/server.ts';
import {
  first,
  aylin,
  jonas,
  mira,
  emil,
  join,
  change,
  newFrame,
  boardWithFrame,
  hide,
  show,
  documentFor,
  withheldFor,
  startVote,
  closeVote,
  startRound,
  codeOf,
  protect,
  setUp,
  prepare,
  reset,
  tearDown,
} from './support/withheld.ts';

beforeAll(setUp);

beforeEach(prepare);

afterEach(reset);

afterAll(tearDown);

it('WRK-13 AK2: with the right to moderate withdrawn should no longer give out the contents', async () => {
  const { board, frame } = await boardWithFrame();
  await hide(jonas, board, frame);
  const before = await withheldFor(jonas, board);

  await aylin.share(board, accountOf('jonas'), 'comment');

  const { status } = await show(jonas, board, frame);
  expect(before).toHaveLength(1);
  expect(await withheldFor(jonas, board)).toEqual([]);
  expect(status).toBe(403);
});

it('WRK-13 AK2: with a frame hidden should tell only people who may moderate to look again', async () => {
  const { board, frame } = await boardWithFrame();
  const [moderator, viewer] = [await join(aylin, board), await join(emil, board)];

  await hide(jonas, board, frame);

  const { area: changed } = await moderator.next('changed');
  // Whatever comes later proves that the notice would have arrived by now.
  const later = randomUUID();
  await change(aylin, board, newNote(later));
  await viewer.next('entries', (message) => JSON.stringify(message).includes(later));
  expect(changed).toBe('withheld');
  expect(viewer.of('changed')).toEqual([]);
});

it('with a hidden frame inside should refuse to hide the frame around it as an object', async () => {
  const { board, frame } = await boardWithFrame();
  const outer = randomUUID();
  await change(aylin, board, newFrame(outer), {
    op: 'set',
    object: frame,
    props: { parent: outer },
  });
  await hide(jonas, board, frame);

  const answer = await jonas.request('POST', `/api/boards/${board}/objects/${outer}/hide`);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'contents_hidden']);
});

it('with a round running should refuse to hide a frame', async () => {
  const { board, frame } = await boardWithFrame();
  await startRound(board, frame);

  const answer = await hide(jonas, board, frame);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'round_running']);
  expect(await withheldFor(jonas, board)).toEqual([]);
});

it('with a vote about the frame should hide it as an object only when the vote is over', async () => {
  const { board, frame, note } = await boardWithFrame();
  const vote = idIn(await startVote(board, frame));
  const hideObject = (object: string) =>
    aylin.request('POST', `/api/boards/${board}/objects/${object}/hide`);

  const during = await hideObject(frame);
  const noteDuring = await hideObject(note);
  await closeVote(board, vote);
  const after = await hideObject(frame);

  expect(codeOf(during)).toBe('vote_running');
  expect([noteDuring.status, after.status]).toEqual([204, 204]);
});

it('with a vote about the frame should refuse to hide it', async () => {
  const { board, frame } = await boardWithFrame();
  await startVote(board, frame);

  const answer = await hide(jonas, board, frame);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'vote_running']);
});

it.each([
  ['a round', startRound],
  ['a vote', startVote],
])('with a hidden frame should refuse to start %s in it', async (...[, start]) => {
  const { board, frame } = await boardWithFrame();
  await hide(jonas, board, frame);

  const answer = await start(board, frame);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'contents_hidden']);
});

it.each([
  ['somebody who may only view', () => emil, 403],
  ['somebody who may edit', () => mira, 204],
])('WRK-13 AK1: with %s should answer by who may moderate', async (...[, who, status]) => {
  const { board, frame } = await boardWithFrame();

  const answer = await hide(who(), board, frame);

  expect(answer.status).toBe(status);
});

it.each(['frame', 'note'] as const)(
  'WRK-13 AK1, ZFL-09 AK2: with the %s protected should let only full access hide the frame',
  async (which) => {
    const prepared = await boardWithFrame();
    const { board, frame } = prepared;
    await protect(board, prepared[which]);

    const refused = await hide(jonas, board, frame);
    const seen = (await documentFor(mira, board)).objects.length;
    const { status } = await hide(aylin, board, frame);

    expect([refused.status, codeOf(refused), seen]).toEqual([403, 'forbidden', 3]);
    expect(status).toBe(204);
  },
);

it.each(['frame', 'note'] as const)(
  'WRK-13 AK1, ZFL-09 AK2: with the %s protected and full access withdrawn should no longer show the contents',
  async (which) => {
    const prepared = await boardWithFrame();
    const { board, frame } = prepared;
    await protect(board, prepared[which]);
    await aylin.share(board, accountOf('jonas'), 'full');
    await hide(jonas, board, frame);
    await aylin.share(board, accountOf('jonas'), 'edit');

    const answer = await show(jonas, board, frame);

    expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
    expect((await documentFor(mira, board)).objects.map(({ id }) => id)).toEqual([frame]);
  },
);

it('ZUS-11 AK2: with a protected note should let only full access hide and show it', async () => {
  const { board, note } = await boardWithFrame();
  await protect(board, note);
  const path = `/api/boards/${board}/objects/${note}`;

  const refused = await jonas.request('POST', `${path}/hide`);
  const answers = [
    await aylin.request('POST', `${path}/hide`),
    await aylin.request('POST', `${path}/show`),
  ];

  expect([refused.status, codeOf(refused)]).toEqual([403, 'forbidden']);
  expect(answers.map(({ status }) => status)).toEqual([204, 204]);
});

it('with something that is no frame should refuse to hide it', async () => {
  const { board, note } = await boardWithFrame();

  const { status } = await hide(jonas, board, note);

  expect(status).toBe(404);
});

it.each([
  ['GET', '/withheld'],
  ['POST', `/frames/${randomUUID()}/hide`],
  ['POST', `/frames/${randomUUID()}/show`],
])(
  'ZUG-10 AK2: with no access should answer %s %s as if there was no board',
  async (method, path) => {
    const board = await aylin.createBoard();

    const { status } = await emil.request(method, `/api/boards/${board}${path}`);

    expect(status).toBe(404);
  },
);

it('WRK-13 AK2: with full access withdrawn while the list is read should not contain what is hidden since', async () => {
  const { board, frame } = await boardWithFrame();
  await aylin.share(board, accountOf('mira'), 'full');
  const access = first.app.get(BoardAccess);
  const rightFor = access.rightFor.bind(access);
  const answers: number[] = [];
  vi.spyOn(access, 'rightFor').mockImplementationOnce(async (...given) => {
    const right = await rightFor(...given);
    await aylin.share(board, accountOf('mira'), 'view');
    answers.push((await hide(jonas, board, frame)).status);
    return right;
  });

  const during = await withheldFor(mira, board);

  expect(answers).toHaveLength(1);
  expect(await withheldFor(jonas, board)).toHaveLength(1);
  expect(during).toEqual([]);
});

it('WRK-13 AK2: with several objects hidden should read all of them with one query', async () => {
  const { board, note, other } = await boardWithFrame();
  for (const object of [note, other]) {
    await aylin.request('POST', `/api/boards/${board}/objects/${object}/hide`);
  }
  const database = first.app.get<Database>(DATABASE);
  let reads = 0;
  const watched = database.withPlugin({
    transformQuery: ({ node }) => node,
    transformResult: ({ result }) => {
      if (result.rows.some((row) => 'object' in row)) reads += 1;
      return Promise.resolve(result);
    },
  });
  const starting = vi
    .spyOn(database, 'transaction')
    .mockImplementation(() => watched.transaction());
  onTestFinished(() => {
    starting.mockRestore();
  });

  const parts = await withheldFor(aylin, board);

  const contents = new Map(parts.map(({ id, objects }) => [id, objects.map((each) => each.id)]));
  expect(contents).toEqual(
    new Map([
      [note, [note]],
      [other, [other]],
    ]),
  );
  expect(reads).toBe(1);
});
