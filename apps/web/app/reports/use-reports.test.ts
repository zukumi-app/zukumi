import type { BoardObject, Id } from '@zukumi/model';
import type { Thread } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { ApiError } from '../api/request';
import { boardObject } from '../board/test-support';
import { comment, thread } from '../comments/test-support';
import * as routes from './routes';
import { useReports } from './use-reports';

vi.mock('./routes');
const server = vi.mocked(routes);

const rude = boardObject('note', {}, { id: 'rude' });
const report = { id: 'report', object: rude.id };

beforeEach(() => {
  vi.resetAllMocks();
  server.loadReports.mockResolvedValue([report]);
});

function show({
  isAllowed = true,
  objects = [rude],
  threads = [],
}: { isAllowed?: boolean; objects?: BoardObject[]; threads?: Thread[] } = {}) {
  const mayModerate = shallowRef(isAllowed);
  const present = shallowRef(objects);
  const places = {
    objectOf: (id: Id) => present.value.find((object) => object.id === id),
    threadOf: (id: Id) => threads.find((candidate) => candidate.id === id),
  };
  return { ...useReports('board', mayModerate, places), mayModerate, present };
}

async function shown(options?: Parameters<typeof show>[0]) {
  const reports = show(options);
  await vi.waitFor(() => {
    expect(reports.open.value).not.toBeNull();
  });
  return reports;
}

it('ZUS-11 AK2: with the right to moderate should list the reported object', async () => {
  const { open } = await shown();

  expect(open.value).toEqual([{ id: 'report', type: 'object', object: rude, isHidden: false }]);
});

it('ZUS-11 AK2: with the reported object hidden should say so', async () => {
  server.loadReports.mockResolvedValue([{ ...report, isHidden: true }]);

  const { open } = await shown();

  expect(open.value).toMatchObject([{ object: rude, isHidden: true }]);
});

it('ZUS-11 AK2: with a reported comment should list it together with its thread', async () => {
  const [first, answer] = [comment({ id: 'first' }), comment({ id: 'answer' })];
  const talk = thread({ id: 'talk', comments: [first, answer] });
  server.loadReports.mockResolvedValue([{ id: 'report', thread: 'talk', comment: 'answer' }]);

  const { open } = await shown({ threads: [talk] });

  expect(open.value).toEqual([{ id: 'report', type: 'comment', thread: talk, comment: answer }]);
});

it.each([
  [
    'the comment deleted',
    [thread({ id: 'talk', comments: [comment({ id: 'answer', body: null })] })],
  ],
  ['the whole thread gone', []],
])('ZUS-11 AK2: with %s should leave its report out', async (_case, threads) => {
  server.loadReports.mockResolvedValue([{ id: 'report', thread: 'talk', comment: 'answer' }]);

  const { open } = await shown({ threads });

  expect(open.value).toEqual([]);
});

it('ZUS-11 AK2: without the right to moderate should not even ask', async () => {
  const { open, load } = show({ isAllowed: false });

  await load();

  expect(server.loadReports).not.toHaveBeenCalled();
  expect(open.value).toBeNull();
});

it('ZUS-11 AK2: with the right to moderate withdrawn should forget the reports', async () => {
  const { open, mayModerate } = await shown();

  mayModerate.value = false;
  await nextTick();

  expect(open.value).toBeNull();
});

it('ZUS-11 AK2: with an answer that arrives after the right has gone should ignore it', async () => {
  let answer: (reports: (typeof report)[]) => void = () => undefined;
  server.loadReports.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  const { open, mayModerate } = show();
  mayModerate.value = false;
  await nextTick();

  answer([report]);
  await Promise.resolve();
  await Promise.resolve();

  expect(open.value).toBeNull();
});

it('ZUS-11 AK2: with the reported object deleted should leave it out', async () => {
  const { open, present } = await shown();

  present.value = [];

  expect(open.value).toEqual([]);
});

it('ZUS-11 AK2: with a report dealt with should leave it out at once', async () => {
  const { open, resolve } = await shown();

  await resolve(report.id);

  expect(server.resolveReport).toHaveBeenCalledExactlyOnceWith('board', report.id);
  expect(open.value).toEqual([]);
});

it('ZUS-11 AK2: with a report somebody else has dealt with should leave it out as well', async () => {
  server.resolveReport.mockRejectedValue(new ApiError('not_found'));
  const { open, resolve } = await shown();

  await resolve(report.id);

  expect(open.value).toEqual([]);
});

it('ZUS-11 AK2: with a failure while dealing with a report should keep it and pass the failure on', async () => {
  const failure = new ApiError('unavailable');
  server.resolveReport.mockRejectedValue(failure);
  const { open, resolve } = await shown();

  await expect(resolve(report.id)).rejects.toBe(failure);

  expect(open.value).toHaveLength(1);
});

it('with a failure while loading should keep what is known and say why', async () => {
  const failure = new ApiError('offline');
  const { open, problem, load } = await shown();
  server.loadReports.mockRejectedValue(failure);

  await load();

  expect(problem.value).toBe(failure);
  expect(open.value).toHaveLength(1);
});
