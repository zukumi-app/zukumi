import type { OwnVotes, VoteInfo } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { ApiError } from '../api/request';
import { minute, openVote } from '../workshop/test-support';
import * as routes from './routes';
import { useVoting, type Voting } from './use-voting';

vi.mock('./routes');
const server = vi.mocked(routes);
const vote = shallowRef<VoteInfo | null>(null);
const mayVote = shallowRef(true);
const failed = vi.fn<(error: unknown) => void>();
let scope: EffectScope;

function own(changes: Partial<OwnVotes> = {}): OwnVotes {
  return { vote: 'vote', choices: [], left: 3, isDone: false, ...changes };
}

const settle = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

async function open(): Promise<Voting> {
  const voting = scope.run(() => useVoting('board', vote, mayVote, failed));
  if (voting === undefined) throw new Error('The scope has ended');
  await settle();
  return voting;
}

beforeEach(() => {
  vi.resetAllMocks();
  server.loadOwnVotes.mockResolvedValue(own());
  vote.value = openVote(minute);
  mayVote.value = true;
  scope = effectScope();
  return () => {
    scope.stop();
  };
});

it('WRK-07 AK2: with the own votes still loading should know already who takes part', () => {
  const taking = scope.run(() => useVoting('board', vote, mayVote, failed));

  expect([taking?.own.value, taking?.takesPart.value]).toEqual([null, true]);
  mayVote.value = false;
  expect(taking?.takesPart.value).toBe(false);
});

it('WRK-07 AK2: with a vote given should show it before the server has answered', async () => {
  server.giveVotes.mockReturnValue(Promise.withResolvers<never>().promise);
  const voting = await open();

  void voting.give('note', 1);

  expect(voting.own.value).toMatchObject({ choices: [{ object: 'note', votes: 1 }], left: 2 });
});

it('WRK-07 AK2: with two quick votes should send them in their order and keep the later one', async () => {
  vote.value = { ...openVote(minute), perObject: 2 };
  const answers: ((answer: OwnVotes) => void)[] = [];
  server.giveVotes.mockImplementation(
    () =>
      new Promise((resolve) => {
        answers.push(resolve);
      }),
  );
  const voting = await open();
  const both = [voting.give('note', 1), voting.give('note', 1)];
  await settle();
  answers[0]?.(own({ choices: [{ object: 'note', votes: 1 }], left: 2 }));
  await settle();
  const between = voting.own.value;
  answers[1]?.(own({ choices: [{ object: 'note', votes: 2 }], left: 1 }));

  await Promise.all(both);

  expect(between?.left).toBe(1);
  expect(server.giveVotes.mock.calls.map(([, , , choice]) => choice)).toEqual([
    { votes: 1, before: 0 },
    { votes: 2, before: 1 },
  ]);
});

it('WRK-07 AK2: with more votes given in another tab should show those instead of the own change', async () => {
  vote.value = { ...openVote(minute), perObject: 3 };
  server.loadOwnVotes.mockResolvedValue(own({ choices: [{ object: 'note', votes: 1 }], left: 2 }));
  const current = own({ choices: [{ object: 'note', votes: 3 }], left: 0 });
  server.giveVotes.mockResolvedValue(current);
  const voting = await open();

  await voting.give('note', 1);

  expect(server.giveVotes).toHaveBeenCalledExactlyOnceWith('board', 'vote', 'note', {
    votes: 2,
    before: 1,
  });
  expect(voting.own.value).toEqual(current);
});

it('with a vote the server refuses should show what really counts', async () => {
  server.giveVotes.mockRejectedValue(new ApiError('no_votes_left'));
  const voting = await open();
  server.loadOwnVotes.mockResolvedValue(own({ left: 0, isDone: true }));

  await expect(voting.give('note', 1)).rejects.toMatchObject({ code: 'no_votes_left' });

  expect(voting.own.value).toEqual(own({ left: 0, isDone: true }));
});

it('with own votes that cannot be loaded should say so', async () => {
  const error = new ApiError('offline');
  server.loadOwnVotes.mockRejectedValue(error);

  await open();

  expect(failed).toHaveBeenCalledExactlyOnceWith(error);
});

it('WRK-07 AK9: with a person who may not vote should not ask for their votes', async () => {
  mayVote.value = false;

  const voting = await open();

  expect(voting.own.value).toBeNull();
  expect(server.loadOwnVotes).not.toHaveBeenCalled();
});

it('WRK-07 AK3: with the vote closed should forget the own votes', async () => {
  const voting = await open();

  vote.value = { ...openVote(minute), result: { ranking: [], voters: 0 } };
  await nextTick();

  expect(voting.own.value).toBeNull();
});

it('WRK-07 AK3: with progress of an earlier vote should not show it', async () => {
  const voting = await open();

  voting.progressed('earlier', { done: 1, total: 2 });

  expect(voting.progress.value).toBeNull();
});

it('WRK-07 AK3: with progress of this vote should show how many are done', async () => {
  const voting = await open();

  voting.progressed('vote', { done: 1, total: 2 });

  expect(voting.progress.value).toEqual({ done: 1, total: 2 });
});

it('WRK-07 AK2: with the last vote on a note taken back should send none for it', async () => {
  server.loadOwnVotes.mockResolvedValue(own({ choices: [{ object: 'note', votes: 1 }], left: 2 }));
  server.giveVotes.mockResolvedValue(own());
  const voting = await open();

  const answer = await voting.give('note', -1);

  expect(answer).toEqual(own());
  expect(server.giveVotes).toHaveBeenCalledExactlyOnceWith('board', 'vote', 'note', {
    votes: 0,
    before: 1,
  });
});

it.each([
  ['a vote to give', (voting: Voting) => voting.give('note', 1)],
  ['being done', (voting: Voting) => voting.report(true)],
])('WRK-07 AK9: with somebody who takes no part and %s should send nothing', async (_case, act) => {
  mayVote.value = false;
  const voting = await open();

  await act(voting);

  expect(server.giveVotes).not.toHaveBeenCalled();
  expect(server.reportDone).not.toHaveBeenCalled();
});

it('WRK-07 AK3: with somebody done should show it before the server has answered', async () => {
  server.reportDone.mockReturnValue(Promise.withResolvers<never>().promise);
  const voting = await open();

  void voting.report(true);
  await settle();

  expect(voting.own.value?.isDone).toBe(true);
  expect(server.reportDone).toHaveBeenCalledExactlyOnceWith('board', 'vote', true);
});

it('WRK-07 AK1: with a vote started should send its settings', async () => {
  const settings = { ...openVote(minute), durationMs: minute, endsAt: null };
  const voting = await open();

  await voting.start(settings);

  expect(server.startVote).toHaveBeenCalledExactlyOnceWith('board', settings);
});

it.each([
  ['the open vote', openVote(minute), [['board', 'vote']]],
  ['no vote', null, []],
])('WRK-07 AK3: with %s should close just that', async (_case, current, calls) => {
  vote.value = current;
  const voting = await open();

  await voting.close();

  expect(server.closeVote.mock.calls).toEqual(calls);
});

it('WRK-07 AK2: with votes given in another tab after the end should not load them any more', async () => {
  vote.value = { ...openVote(minute), result: { ranking: [], voters: 0 } };
  const voting = await open();

  await voting.reload();

  expect(server.loadOwnVotes).not.toHaveBeenCalled();
});

it('WRK-07 AK2: with no connection should take back a vote the server does not know', async () => {
  server.loadOwnVotes.mockResolvedValueOnce(own({ left: 2 }));
  const voting = await open();
  server.giveVotes.mockRejectedValue(new ApiError('offline'));
  server.loadOwnVotes.mockRejectedValue(new ApiError('offline'));

  await expect(voting.give('note', 1)).rejects.toMatchObject({ code: 'offline' });

  expect(voting.own.value).toEqual(own({ left: 2 }));
});

it('WRK-07 AK2: with the second of two votes lost should keep the first', async () => {
  const first = own({ choices: [{ object: 'note', votes: 1 }], left: 2 });
  const voting = await open();
  server.giveVotes.mockResolvedValueOnce(first).mockRejectedValueOnce(new ApiError('offline'));
  server.loadOwnVotes.mockRejectedValue(new ApiError('offline'));
  const [, second] = [voting.give('note', 1), voting.give('other', 1)];

  await expect(second).rejects.toMatchObject({ code: 'offline' });

  expect(voting.own.value).toEqual(first);
});

it('WRK-07 AK2: with a vote lost and another one begun meanwhile should leave that one alone', async () => {
  const voting = await open();
  let refuse: (error: Error) => void = () => undefined;
  server.giveVotes.mockReturnValue(
    new Promise((_resolve, reject) => {
      refuse = reject;
    }),
  );
  const lost = voting.give('note', 1);
  await settle();
  server.loadOwnVotes.mockResolvedValue(own({ vote: 'next', left: 5 }));
  vote.value = { ...openVote(minute), id: 'next' };
  await settle();

  refuse(new ApiError('offline'));

  await expect(lost).rejects.toMatchObject({ code: 'offline' });
  expect(voting.own.value).toEqual(own({ vote: 'next', left: 5 }));
});
