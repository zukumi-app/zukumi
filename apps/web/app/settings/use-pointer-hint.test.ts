import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, type EffectScope } from 'vue';
import { usePreferences } from '../composables/usePreferences';
import { dismissAllNotices, notices } from '../notice/notices';
import { preferencesOf, signedIn, somebody } from '../session/test-support';
import { usePointerHint } from './use-pointer-hint';

vi.mock(import('../composables/useText'), () => ({ useText: () => (key: string) => key }));
vi.mock(import('../composables/usePreferences'), async () => {
  const { signedIn: me } = await import('../session/test-support');
  // Shown at once, as in the app.
  const change = vi.fn((patch: object) => {
    if (me.value !== null) {
      me.value = { ...me.value, preferences: { ...me.value.preferences, ...patch } };
    }
    return Promise.resolve();
  });
  const others = { start: () => Promise.resolve(), suggest: () => Promise.resolve() };
  return { usePreferences: () => ({ ...others, change }) };
});
vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('../session/test-support');
  return { currentMe };
});

const { change } = usePreferences();
let scope: EffectScope;

function start(mayHidePointer: boolean, showOwnPointer: boolean, pointerHintShown = false): void {
  signedIn.value = somebody('pia', {
    mayHidePointer,
    preferences: preferencesOf({ showOwnPointer, pointerHintShown }),
  });
  scope.run(usePointerHint);
}

async function decide(mayHidePointer: boolean): Promise<void> {
  if (signedIn.value !== null) signedIn.value = { ...signedIn.value, mayHidePointer };
  await nextTick();
}

const texts = () => notices.value.map(({ text }) => text);

beforeEach(() => {
  scope = effectScope();
});

afterEach(() => {
  scope.stop();
  dismissAllNotices();
  vi.clearAllMocks();
});

it('ZUS-02 AK5: with the own pointer hidden and that no longer allowed should say so until somebody closes it', async () => {
  start(false, false);
  await nextTick();

  expect(notices.value).toMatchObject([
    { text: 'pointerHint.text', stays: true, outlivesBoard: true },
  ]);
  expect(vi.mocked(change).mock.calls).toEqual([[{ pointerHintShown: true }]]);
});

it('with the decision made while a board is open should say so at once', async () => {
  start(true, false);
  const before = texts();

  await decide(false);

  expect([before, texts()]).toEqual([[], ['pointerHint.text']]);
});

it.each([
  ['the own pointer shown anyway', false, true, false],
  ['hiding allowed', true, false, false],
  ['the hint shown before', false, false, true],
])('with %s should stay silent', (_case, mayHide, shows, isTold) => {
  start(mayHide, shows, isTold);

  expect(texts()).toEqual([]);
  expect(change).not.toHaveBeenCalled();
});

it('with hiding allowed again should take the hint away, and give it with the next such decision', async () => {
  start(false, false);
  await decide(true);
  const allowed = texts();

  await decide(false);

  expect([allowed, texts()]).toEqual([[], ['pointerHint.text']]);
});

it('with no connection for saving should still show the hint', () => {
  vi.mocked(change).mockRejectedValueOnce(new Error('offline'));

  start(false, false);

  expect(texts()).toEqual(['pointerHint.text']);
});
