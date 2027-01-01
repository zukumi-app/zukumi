import { longestRoundMs, type RoundInfo } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { roundMoment, untilNextMoment } from './round-moment';
import { openRound } from './test-support';

const start = Date.parse('2026-12-23T12:00:00.000Z');
const at = (milliseconds: number) => new Date(start + milliseconds).toISOString();

function round(change: Partial<RoundInfo> = {}): RoundInfo {
  return openRound({ startsAt: at(0), endsAt: at(60_000), ...change });
}

function waitAt(info: RoundInfo, now: number): number | null {
  const moment = roundMoment(info, start + now);
  return moment === null ? null : untilNextMoment(moment, start + now);
}

it('WRK-04 AK1: with a round about to start should count down to it', () => {
  expect(roundMoment(round(), start - 3_200)).toMatchObject({ phase: 'announced', count: 4 });
});

it('with a round running should count nothing', () => {
  expect(roundMoment(round(), start + 1)).toMatchObject({ phase: 'running', count: null });
});

it('WRK-06 AK2: with the time over should count down five seconds', () => {
  expect(roundMoment(round(), start + 60_000)).toMatchObject({ phase: 'countdown', count: 5 });
});

it('with the last moment of the countdown should not say zero', () => {
  expect(roundMoment(round(), start + 64_999)).toMatchObject({ phase: 'countdown', count: 1 });
});

it('with the countdown over should wait for the reveal', () => {
  expect(roundMoment(round(), start + 65_000)).toMatchObject({ phase: 'revealing', count: null });
});

it('with the notes in view should be over', () => {
  expect(roundMoment(round({ shownAt: at(67_000) }), start + 67_000)).toBeNull();
});

it('with a countdown should look again with the next second', () => {
  expect(waitAt(round(), -3_200)).toBe(200);
});

it('with a full second left should look again after that second', () => {
  expect(waitAt(round(), -3_000)).toBe(1_000);
});

it('with a limit should look again when the time is over', () => {
  expect(waitAt(round(), 20_000)).toBe(40_000);
});

it('with the reveal announced should look again at that moment', () => {
  expect(waitAt(round({ shownAt: at(67_000) }), 66_000)).toBe(1_000);
});

it('with nothing announced should wait for the server', () => {
  expect(waitAt(round({ endsAt: null }), 5_000)).toBeNull();
});

it('with the reveal missing should look again once it is overdue', () => {
  expect(waitAt(round(), 65_500)).toBe(59_500);
  expect(waitAt(round(), 125_000)).toBeNull();
});

it.each([
  ['a limit', round(), 125_000],
  ['no limit', round({ endsAt: null }), longestRoundMs + 65_000],
])('with %s should be overdue a minute after the countdown', (_, info, overdue) => {
  expect(roundMoment(info, start + overdue - 1)).toMatchObject({ isOverdue: false });
  expect(roundMoment(info, start + overdue)).toMatchObject({ phase: 'revealing', isOverdue: true });
});

it('with the reveal announced should not be overdue, however late it comes', () => {
  const late = round({ shownAt: at(300_000) });
  expect(roundMoment(late, start + 299_000)).toMatchObject({ isOverdue: false });
});
