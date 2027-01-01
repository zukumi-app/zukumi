import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef, type EffectScope } from 'vue';
import type { FinalReason } from './live-connection';
import {
  hasOwnWork,
  hasUnsentText,
  isFieldInUse,
  useEndNotice,
  type EndNotice,
} from './use-end-notice';

const reason = shallowRef<FinalReason | null>(null);
let isWriting: boolean;
let scope: EffectScope;
let notice: EndNotice;

beforeEach(() => {
  vi.useFakeTimers();
  reason.value = null;
  isWriting = false;
  scope = effectScope();
  scope.run(() => {
    notice = useEndNotice(
      () => reason.value,
      () => isWriting,
    );
  });
});

afterEach(() => {
  scope.stop();
  vi.useRealTimers();
});

it('ZUS-06 AK2: with somebody writing should not ask to load the new version', () => {
  isWriting = true;
  reason.value = 'protocol_unsupported';

  vi.advanceTimersByTime(60_000);

  expect(notice.ended.value).toBeNull();
});

it('ZUS-06 AK2: with the writing done should ask shortly after', () => {
  isWriting = true;
  reason.value = 'protocol_unsupported';
  vi.advanceTimersByTime(10_000);
  isWriting = false;

  vi.advanceTimersByTime(2_000);

  expect(notice.ended.value).toBe('protocol_unsupported');
});

it('ZUS-06 AK2: with somebody going on to the next note should not interrupt in between', () => {
  isWriting = true;
  reason.value = 'protocol_unsupported';
  vi.advanceTimersByTime(5_000);
  isWriting = false;
  vi.advanceTimersByTime(1_000);
  isWriting = true;

  vi.advanceTimersByTime(10_000);

  expect(notice.ended.value).toBeNull();
});

it('ZUS-06 AK2: with the request shown should keep it, whatever has the focus then', () => {
  reason.value = 'protocol_unsupported';
  vi.advanceTimersByTime(2_000);
  isWriting = true;

  vi.advanceTimersByTime(10_000);

  expect(notice.ended.value).toBe('protocol_unsupported');
});

it.each(['no_access', 'signed_out', 'too_many_connections', 'board_full'] as const)(
  'with the reason %s should tell at once, even while somebody is writing',
  (current) => {
    isWriting = true;

    reason.value = current;

    expect(notice.ended.value).toBe(current);
  },
);

it('with the connection back before anybody was told should stay quiet', () => {
  reason.value = 'protocol_unsupported';
  vi.advanceTimersByTime(1_000);
  reason.value = null;

  vi.advanceTimersByTime(10_000);

  expect(notice.ended.value).toBeNull();
});

it('ZUS-06 AK2: with the notice closed should give time and ask again later', () => {
  reason.value = 'protocol_unsupported';
  vi.advanceTimersByTime(2_000);

  notice.postpone();

  vi.advanceTimersByTime(59_000);
  expect(notice.ended.value).toBeNull();
  vi.advanceTimersByTime(1_000);
  expect(notice.ended.value).toBe('protocol_unsupported');
});

it.each([
  ['a field in use', {}, true],
  ['the focus elsewhere', null, false],
])('ZUS-06 AK2: with %s should know whether somebody is writing', (_case, field, expected) => {
  const activeElement = { closest: () => field };

  expect(isFieldInUse({ activeElement })).toBe(expected);
});

it.each([
  ['a comment that was not sent', {}, true],
  ['nothing left to send', null, false],
])('ZUS-06 AK2: with %s should know whether loading anew loses it', (_case, found, expected) => {
  expect(hasUnsentText({ querySelector: () => found })).toBe(expected);
});

it.each([
  ['everything saved', {}, false],
  ['a change the server does not have', { waitingObjects: 1 }, true],
  ['a picture on its way', { waitingPictures: 1 }, true],
  ['a text that lost its place', { keptTexts: [{}] }, true],
  ['a change too old to be sent', { undecided: [{}] }, true],
  ['a hidden note after the reveal', { lateNotes: [{}] }, true],
])('ZUS-06 AK2: with %s should know whether work is only here', (_case, work, expected) => {
  const nothing = { keptTexts: [], undecided: [], lateNotes: [] };
  const saved = { waitingObjects: 0, waitingPictures: 0, ...nothing };

  expect(hasOwnWork({ ...saved, ...work })).toBe(expected);
});
