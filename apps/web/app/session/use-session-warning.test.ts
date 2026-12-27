import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, type EffectScope } from 'vue';
import { dismissNotice, dismissNotices, notices } from '../notice/notices';
import { setAnonymousNotes } from '../rounds/anonymous-writing';
import { signInBeside } from './renew';
import { currentMe, refreshSessionEnd } from './session';
import { useSessionWarning } from './use-session-warning';

vi.mock('./session', async () => {
  const { shallowRef } = await import('vue');
  return { currentMe: shallowRef(null), refreshSessionEnd: vi.fn(async () => undefined) };
});
vi.mock('./renew', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./renew')>()),
  signInBeside: vi.fn(() => () => undefined),
}));

const minute = 60_000;
const start = Date.UTC(2026, 11, 26, 9);
const me = (role: string, minutes = 60) => ({
  person: { id: 'pia' },
  role,
  sessionExpiresAt: new Date(start + minutes * minute).toISOString(),
});
const signedIn = currentMe as unknown as { value: ReturnType<typeof me> | null };
const translate = vi.fn((key: string, _named?: { time: string }) => key);
const texts = () => notices.value.map(({ text }) => text);
let scope: EffectScope;

beforeEach(() => {
  vi.useFakeTimers({ now: start });
  vi.stubGlobal('useText', () => translate);
  vi.stubGlobal('useFormats', () => ({ value: 'en-GB' }));
  signedIn.value = me('member');
  scope = effectScope();
  scope.run(useSessionWarning);
});

afterEach(() => {
  scope.stop();
  setAnonymousNotes(false);
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('ZUG-03 AK1: with ten minutes left should warn and leave the warning until somebody acts', () => {
  vi.advanceTimersByTime(50 * minute - 1);
  const before = texts();

  vi.advanceTimersByTime(1);
  vi.advanceTimersByTime(9 * minute);

  expect(before).toEqual([]);
  expect(texts()).toEqual(['ended.soon']);
});

it('ZUG-03 AK1: with the warning shown should name the time of day, which stays true', () => {
  vi.advanceTimersByTime(50 * minute);

  expect(translate).toHaveBeenCalledWith('ended.soon', {
    time: expect.stringMatching(/^\d\d:\d\d$/),
  });
});

it('ZUG-03 AK1: with the board left meanwhile should still show the warning on the next page', () => {
  vi.advanceTimersByTime(50 * minute);

  dismissNotices();

  expect(texts()).toEqual(['ended.soon']);
});

it('ZUG-03 AK1: with "Sign in again" should open the second window and then ask for the new end', () => {
  vi.advanceTimersByTime(50 * minute);

  notices.value[0]?.action?.run();

  expect(notices.value[0]?.action?.label).toBe('ended.signIn');
  expect(signInBeside).toHaveBeenCalledOnce();
  expect(refreshSessionEnd).not.toHaveBeenCalled();
  vi.mocked(signInBeside).mock.calls[0]?.[0]();
  expect(refreshSessionEnd).toHaveBeenCalledOnce();
});

it('ZUG-03 AK1: with the warning closed and a setting changed should not warn again', async () => {
  vi.advanceTimersByTime(50 * minute);
  dismissNotice(notices.value[0]?.id ?? 0);

  signedIn.value = me('member');
  await nextTick();
  vi.advanceTimersByTime(minute);

  expect(texts()).toEqual([]);
});

it('ZUG-03 AK1: with the same person signed in again should take the warning away and warn before the new end', async () => {
  vi.advanceTimersByTime(50 * minute);

  signedIn.value = me('member', 180);
  await nextTick();

  const afterwards = texts();
  vi.advanceTimersByTime(120 * minute);
  expect(afterwards).toEqual([]);
  expect(texts()).toEqual(['ended.soon']);
});

it('ZUG-03 AK1: with the session over should take the warning away and look for a new one', () => {
  vi.advanceTimersByTime(60 * minute - 1);
  const before = texts();

  vi.advanceTimersByTime(1);

  expect(before).toEqual(['ended.soon']);
  expect(texts()).toEqual([]);
  expect(refreshSessionEnd).toHaveBeenCalledOnce();
});

it('ZUG-03 AK1: with the person signed out should take the warning away', async () => {
  vi.advanceTimersByTime(50 * minute);

  signedIn.value = null;
  await nextTick();

  expect(texts()).toEqual([]);
});

it('ZUG-03 AK1: with a guest should warn without offering a sign-in, which guests do not have', () => {
  signedIn.value = me('link_guest');

  vi.advanceTimersByTime(50 * minute);

  expect(notices.value).toMatchObject([{ text: 'guest.soon', stays: true }]);
  expect(notices.value[0]).not.toHaveProperty('action');
});

it('ZUG-03 AK1: with own notes in an anonymous round should say what a new sign-in costs', () => {
  setAnonymousNotes(true);

  vi.advanceTimersByTime(50 * minute);

  expect(texts()).toEqual(['ended.soonInRound']);
});

it('ZUG-03 AK1: with an anonymous round begun after the warning should say what a new sign-in costs', async () => {
  vi.advanceTimersByTime(50 * minute);

  setAnonymousNotes(true);
  await nextTick();

  expect(texts()).toEqual(['ended.soonInRound']);
});

it('ZUG-03 AK1: with the notes revealed after the warning should no longer speak of them', async () => {
  setAnonymousNotes(true);
  vi.advanceTimersByTime(50 * minute);

  setAnonymousNotes(false);
  await nextTick();

  expect(texts()).toEqual(['ended.soon']);
});

it('ZUG-03 AK1: with the warning closed before an anonymous round should not come back', async () => {
  vi.advanceTimersByTime(50 * minute);
  dismissNotice(notices.value[0]?.id ?? 0);

  setAnonymousNotes(true);
  await nextTick();

  expect(texts()).toEqual([]);
});
