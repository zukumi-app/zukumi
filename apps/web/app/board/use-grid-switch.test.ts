import { beforeEach, expect, it, vi } from 'vitest';
import * as routes from '../api/routes';
import { usePreferences } from '../composables/usePreferences';
import { currentMe, forgetSession, startSession } from '../session/session';
import { meOf, preferencesOf } from '../session/test-support';
import { useGridSwitch } from './use-grid-switch';

vi.mock('../api/routes');

beforeEach(async () => {
  vi.resetAllMocks();
  forgetSession();
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'the usual words');
  vi.stubGlobal('useColorMode', () => ({ preference: 'system' }));
  vi.stubGlobal('useNuxtApp', () => ({
    $areas: { prepare: () => Promise.resolve() },
    $i18n: {
      t: (key: string) => key,
      setLocale: () => Promise.resolve(),
    },
  }));
  vi.mocked(routes.loadMe).mockResolvedValue(
    meOf({ preferences: preferencesOf({ grid: 'fine' }) }),
  );
  await startSession({
    setLanguage: () => Promise.resolve(),
    setColorScheme: () => undefined,
    notKept: () => undefined,
  });
  return () => {
    vi.unstubAllGlobals();
  };
});

it('PER-05 AK2: with the grid switched off and on again should be as fine as before', () => {
  vi.mocked(routes.savePreferences).mockReturnValue(Promise.withResolvers<never>().promise);
  const { isOn, toggle } = useGridSwitch();

  toggle();
  const between = isOn.value;
  toggle();

  expect(between).toBe(false);
  expect(currentMe.value?.preferences.grid).toBe('fine');
});

it('PER-05 AK2: with the grid switched off in the settings should come back as fine as it was', async () => {
  vi.mocked(routes.savePreferences).mockReturnValue(Promise.withResolvers<never>().promise);
  const { isOn, toggle } = useGridSwitch();
  void usePreferences().change({ grid: 'off' });
  await vi.waitFor(() => {
    expect(isOn.value).toBe(false);
  });

  toggle();

  expect(currentMe.value?.preferences.grid).toBe('fine');
});
