import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { usePreferences } from '../composables/usePreferences';
import { dismissNotices, notices } from '../notice/notices';
import { signedIn, somebody, preferencesOf } from '../session/test-support';
import { closeMySpace, firstSearch, isMySpaceOpen } from './my-space';
import { useSettingsHint } from './use-settings-hint';

let words = '';
vi.mock(import('../composables/useText'), () => ({
  useText: () => (key: string) => `${words}${key}`,
}));
vi.mock(import('../composables/usePreferences'), () => {
  const change = vi.fn(() => Promise.resolve());
  const others = { start: () => Promise.resolve(), suggest: () => Promise.resolve() };
  return { usePreferences: () => ({ ...others, change }) };
});
vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('../session/test-support');
  return { currentMe };
});

const route = shallowRef({ path: '/' });
const { change } = usePreferences();
let scope: EffectScope;

function start(settingsHintShown: boolean): void {
  signedIn.value = somebody('pia', {
    preferences: preferencesOf({ settingsHintShown }),
  });
  scope.run(useSettingsHint);
}

beforeEach(() => {
  words = '';
  vi.stubGlobal('useRouter', () => ({ currentRoute: route }));
  route.value = { path: '/' };
  scope = effectScope();
});

afterEach(() => {
  scope.stop();
  dismissNotices();
  closeMySpace();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('BAR-09 AK4: with a new person on the first page should show the hint until somebody closes it, and store only that', () => {
  start(false);

  expect(notices.value).toMatchObject([{ text: 'settingsHint.text', stays: true }]);
  expect(vi.mocked(change).mock.calls).toEqual([[{ settingsHintShown: true }]]);
});

it('BAR-09 AK4: with the hint followed should open the settings at the right place and store nothing more', () => {
  start(false);

  notices.value[0]?.action?.run();

  expect([isMySpaceOpen.value, firstSearch.value]).toEqual([true, 'settingsHint.open']);
  expect(change).toHaveBeenCalledOnce();
});

it('BAR-09 AK4: with another language chosen since should look for the settings in that one', () => {
  start(false);
  words = 'Deutsch ';

  notices.value[0]?.action?.run();

  expect(firstSearch.value).toBe('Deutsch settingsHint.open');
});

it('BAR-09 AK4: with the hint shown before should stay silent', () => {
  start(true);

  expect(notices.value).toEqual([]);
  expect(change).not.toHaveBeenCalled();
});

it('BAR-09 AK4: with a board opened first should wait for the first page, and leave with it', async () => {
  route.value = { path: '/boards/1' };
  start(false);
  const onTheBoard = notices.value.length;

  route.value = { path: '/' };
  await nextTick();
  const onTheFirstPage = notices.value.length;
  route.value = { path: '/boards/1' };
  await nextTick();

  expect([onTheBoard, onTheFirstPage, notices.value.length]).toEqual([0, 1, 0]);
});

it('with no connection for saving should still show the hint', () => {
  vi.mocked(change).mockRejectedValueOnce(new Error('offline'));

  start(false);

  expect(notices.value).toHaveLength(1);
});
