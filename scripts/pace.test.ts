import { expect, it } from 'vitest';
import { describeWays, expectedWays, judge, type TimedStep } from '../tests/e2e/pace/limits.ts';
import { untilQuiet } from '../tests/e2e/pace/quiet.ts';

type Request = TimedStep['asked'][number];

function step(changes: Partial<TimedStep> = {}): TimedStep {
  return {
    way: 'Sign out',
    round: 1,
    firstMs: 40,
    doneMs: 300,
    blockMs: 0,
    asked: [],
    ...changes,
  };
}

function request(changes: Partial<Request> = {}): Request {
  return {
    method: 'GET',
    path: '/api/boards',
    status: 200,
    browserMs: 20,
    queuedMs: 0,
    endedMs: 20,
    id: 'a',
    serverMs: 10,
    ...changes,
  };
}

const nothing = () => Promise.resolve();

it('with every way in time should find nothing', () => {
  expect(judge([step(), step({ round: 2 })], { 'Sign out': 2 })).toEqual([]);
});

it.each([
  { what: 'first reaction', changes: { firstMs: 201 } },
  { what: 'done', changes: { doneMs: 1_001 } },
  { what: 'blocked', changes: { blockMs: 201 } },
])('with $what above its limit should name the way', ({ what, changes }) => {
  expect(judge([step(changes)], {})).toEqual([expect.stringContaining(`Sign out, ${what}: `)]);
});

it('with one slow round of three should accept up to twice of the limit', () => {
  const rounds = [step(), step({ firstMs: 400 }), step()];

  expect(judge(rounds, {})).toEqual([]);
});

it('with one round above twice of the limit should name the way', () => {
  const rounds = [step(), step({ firstMs: 401 }), step()];

  expect(judge(rounds, {})).toEqual([expect.stringContaining('40, 401, 40 ms, allowed 200')]);
});

it('with a way that never ended should say so', () => {
  expect(judge([step({ doneMs: null })], {})).toEqual(['Sign out: not done in time']);
});

it('with too few rounds should name what is missing', () => {
  expect(judge([step()], { 'Sign out': 2, 'Sign in': 1 })).toEqual([
    'Sign out: measured 1 of 2 times',
    'Sign in: measured 0 of 1 times',
  ]);
});

it('with an answer the browser keeps back should name the way', () => {
  const asked = [request({ browserMs: 900, queuedMs: 100, serverMs: 400 })];

  expect(judge([step({ asked })], {})).toEqual([
    expect.stringContaining('request beyond the server: 400 ms'),
  ]);
});

it('with only the ways of a session wanted should not ask for boards', () => {
  const ways = expectedWays('session', 3);

  expect(ways).toMatchObject({ 'Sign in': 3 });
  expect(ways).not.toHaveProperty('Create a board');
});

it('with several rounds should show half of them and the longest', () => {
  const rounds = [step({ doneMs: 100 }), step({ doneMs: null }), step({ doneMs: 200 })];

  expect(describeWays(rounds)).toContain('Sign out: first reaction 40 to 40, done 200 to never');
});

it('with a machine that calms down should go on', async () => {
  const loads = [30, 12, 4];

  await expect(untilQuiet(() => loads.shift() ?? 0, 10, nothing)).resolves.toBeUndefined();

  expect(loads).toEqual([]);
});

it('with a machine that stays busy should refuse to measure', async () => {
  await expect(untilQuiet(() => 30, 10, nothing)).rejects.toThrow('busy, load 30.0 instead of 10');
});
