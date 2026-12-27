import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, type EffectScope } from 'vue';
import { useInvitation } from './use-invitation';

const mira = { id: 'mira', name: 'Mira', color: 'berry', label: null } as const;
const isBusy = vi.fn<() => boolean>();
const join = vi.fn<() => void>();
let scope: EffectScope;

beforeEach(() => {
  vi.useFakeTimers();
  isBusy.mockReset().mockReturnValue(false);
  join.mockReset();
  scope = effectScope();
  return () => {
    scope.stop();
    vi.useRealTimers();
  };
});

function open(): ReturnType<typeof useInvitation> {
  const opened = scope.run(() => useInvitation({ isBusy, join }));
  if (opened === undefined) throw new Error('The scope has ended');
  return opened;
}

it('WRK-11 AK1: with an invitation should count down before anything moves', () => {
  const { state, invite } = open();
  invite(mira);

  vi.advanceTimersByTime(2_000);

  expect(state.value).toEqual({ type: 'announced', by: mira, seconds: 3 });
  expect(join).not.toHaveBeenCalled();
});

it('WRK-11 AK1: with nothing chosen should join after five seconds', () => {
  open().invite(mira);

  vi.advanceTimersByTime(5_000);

  expect(join).toHaveBeenCalledOnce();
});

it('WRK-11 AK1: with "stay here" chosen should not join', () => {
  const { invite, settle } = open();
  invite(mira);

  settle();
  vi.advanceTimersByTime(10_000);

  expect(join).not.toHaveBeenCalled();
});

it('WRK-11 AK1: with the person writing should not join but keep the way open', () => {
  isBusy.mockReturnValue(true);
  const { state, invite } = open();
  invite(mira);

  vi.advanceTimersByTime(5_000);

  expect(state.value).toEqual({ type: 'missed', by: mira });
  expect(join).not.toHaveBeenCalled();
});

it('with a second invitation should only follow the latest', () => {
  const { invite } = open();
  invite(mira);
  vi.advanceTimersByTime(3_000);

  invite(mira);
  vi.advanceTimersByTime(4_000);

  expect(join).not.toHaveBeenCalled();
});
