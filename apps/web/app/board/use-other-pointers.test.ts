import { beforeEach, expect, it, vi } from 'vitest';
import { announcement } from '../announce/announcer';
import * as routes from '../api/routes';
import { notices } from '../notice/notices';
import { forgetSession, startSession } from '../session/session';
import { useOtherPointers } from './use-other-pointers';
import { preferencesOf, meOf } from '../session/test-support';

vi.mock('../api/routes');

const preferences = preferencesOf({ language: 'en', showOtherPointers: true });

beforeEach(async () => {
  vi.resetAllMocks();
  forgetSession();
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'the usual words');
  vi.stubGlobal('useColorMode', () => ({ preference: 'system' }));
  vi.stubGlobal('useNuxtApp', () => ({
    $areas: { prepare: () => Promise.resolve() },
    $i18n: {
      localeCodes: { value: ['en', 'de'] },
      t: (key: string) => key,
      loadLocaleMessages: () => Promise.resolve(),
      setLocale: () => Promise.resolve(),
      te: () => true,
    },
  }));
  vi.mocked(routes.loadMe).mockResolvedValue(meOf({ role: 'member', preferences }));
  await startSession({
    setLanguage: () => Promise.resolve(),
    setColorScheme: () => undefined,
    notKept: () => undefined,
  });
  return () => {
    vi.unstubAllGlobals();
  };
});

it('ZUS-02 AK3: with the pointers of others switched off should hide them at once and save it', async () => {
  vi.mocked(routes.savePreferences).mockReturnValue(Promise.withResolvers<never>().promise);
  const { areShown, toggle } = useOtherPointers();

  toggle();

  expect(areShown.value).toBe(false);
  expect(announcement.value).toContain('board.pointers.hidden');
  await vi.waitFor(() => {
    expect(routes.savePreferences).toHaveBeenCalledExactlyOnceWith({ showOtherPointers: false });
  });
});

it('ZUS-02 AK3: with a choice that cannot be saved should show them again and say why', async () => {
  vi.mocked(routes.savePreferences).mockRejectedValue(new Error('offline'));
  const { areShown, toggle } = useOtherPointers();

  toggle();

  await vi.waitFor(() => {
    expect(notices.value).toHaveLength(1);
  });
  expect(areShown.value).toBe(true);
});

it('ZUS-02 AK3: with the pointers of others switched on again should show them and say so', () => {
  vi.mocked(routes.savePreferences).mockReturnValue(Promise.withResolvers<never>().promise);
  const { areShown, toggle } = useOtherPointers();
  toggle();

  toggle();

  expect(areShown.value).toBe(true);
  expect(announcement.value).toContain('board.pointers.shown');
});

it('ZUS-02 AK3: with the session over should show them as usual', () => {
  forgetSession();

  expect(useOtherPointers().areShown.value).toBe(true);
});
