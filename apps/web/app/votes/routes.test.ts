import type { VoteInfo } from '@zukumi/model/service';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import * as savedObjects from '../connection/saved-objects';
import { answerRequests, minute, openVote } from '../workshop/test-support';
import { closeVote, giveVotes, loadOwnVotes, loadVotes, reportDone, startVote } from './routes';

const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const object = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
const vote: VoteInfo = { ...openVote(minute), id: '5a1d9c7e-2b64-4f0a-8c3d-7e6f5a4b3c21' };
const own = { vote: vote.id, choices: [{ object, votes: 2 }], left: 1, isDone: false };
const path = `/api/boards/${board}/votes`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('WRK-07 AK1: with a vote started should send its rules and give the vote', async () => {
  const { question, perPerson, perObject, guestsMayVote, frame } = vote;
  const rules = { question, perPerson, perObject, guestsMayVote, frame };
  const settings = { ...rules, durationMs: minute, endsAt: null };
  const asked = answerRequests(vote);

  const started = await startVote(board, settings);

  expect(asked()).toMatchObject([{ method: 'POST', path, body: settings }]);
  expect(started).toEqual(vote);
});

it('WRK-07 AK2: with votes given should name the new number, so that a repeated request changes nothing', async () => {
  const asked = answerRequests(own);

  const answer = await giveVotes(board, vote.id, object, { votes: 2, before: 1 });

  expect(asked()).toMatchObject([
    { method: 'PUT', path: `${path}/${vote.id}/choices/${object}`, body: { votes: 2, before: 1 } },
  ]);
  expect(answer).toEqual(own);
});

it.each([
  ['done', true, 'PUT'],
  ['not done after all', false, 'DELETE'],
])('WRK-07 AK3: with somebody %s should tell the server', async (_case, isDone, method) => {
  const asked = answerRequests({ ...own, isDone });

  const answer = await reportDone(board, vote.id, isDone);

  expect(asked()).toMatchObject([{ method, path: `${path}/${vote.id}/done` }]);
  expect(answer.isDone).toBe(isDone);
});

it('WRK-07 AK2: with the board opened during a vote should load the own votes', async () => {
  const asked = answerRequests(own);

  const answer = await loadOwnVotes(board, vote.id);

  expect(asked()).toMatchObject([{ method: 'GET', path: `${path}/${vote.id}/own` }]);
  expect(answer).toEqual(own);
});

it('WRK-07 AK3: with a vote closed should give its result', async () => {
  const closed = { ...vote, result: { ranking: [{ object, votes: 2 }], voters: 1 } };
  const asked = answerRequests(closed);

  const answer = await closeVote(board, vote.id);

  expect(asked()).toMatchObject([{ method: 'POST', path: `${path}/${vote.id}/close` }]);
  expect(answer.result).toEqual(closed.result);
});

it('WRK-07 AK6: with votes in the past should give them, newest first as the server sends them', async () => {
  const earlier = { ...vote, id: object };
  const asked = answerRequests({ items: [vote, earlier], next: null });

  const votes = await loadVotes(board);

  expect(asked()).toMatchObject([{ method: 'GET', path }]);
  expect(votes.map(({ id }) => id)).toEqual([vote.id, earlier.id]);
});

it('WRK-07 AK5: with the frame of a vote not saved yet should wait for it', async () => {
  const waits = vi.spyOn(savedObjects, 'whenSaved').mockRejectedValue(new ApiError('offline'));
  const asked = answerRequests(vote);
  const { question, perPerson, perObject, guestsMayVote } = vote;
  const rules = { question, perPerson, perObject, guestsMayVote, durationMs: null, endsAt: null };

  const started = startVote(board, { ...rules, frame: object });

  await expect(started).rejects.toMatchObject({ code: 'offline' });
  expect(waits).toHaveBeenCalledExactlyOnceWith(object, 'fails');
  expect(asked()).toEqual([]);
});
