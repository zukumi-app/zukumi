import { beforeEach, expect, it, vi } from 'vitest';
import * as routes from '../api/routes';
import { forgetSession } from '../session/session';
import { usePreferences } from './usePreferences';
import { preferencesOf, meOf } from '../session/test-support';

vi.mock('../api/routes');

const preferences = preferencesOf({ language: 'de', colorScheme: 'dark' });
const steps: string[] = [];
const colorMode = { preference: 'system' };
let hasFirstTexts = true;

beforeEach(() => {
  steps.length = 0;
  hasFirstTexts = true;
  colorMode.preference = 'system';
  forgetSession();
  vi.mocked(routes.loadMe).mockResolvedValue(meOf({ role: 'member', preferences }));
  vi.stubGlobal('useProblemText', () => () => 'the usual words');
  vi.stubGlobal('useColorMode', () => colorMode);
  vi.stubGlobal('useNuxtApp', () => ({
    $areas: {
      prepare: async (language: string) => {
        steps.push(`load ${language}`);
        await Promise.resolve();
        steps.push(`loaded ${language}`);
      },
    },
    $i18n: {
      localeCodes: { value: ['en', 'de'] },
      // Resolves even if nothing has arrived.
      loadLocaleMessages: async (language: string) => {
        steps.push(`load first ${language}`);
        await Promise.resolve();
        steps.push(`loaded first ${language}`);
      },
      te: () => hasFirstTexts,
      setLocale: (language: string) => {
        steps.push(`show ${language}`);
        return Promise.resolve();
      },
    },
  }));
  return () => {
    vi.unstubAllGlobals();
  };
});

it('SPR-02 AK5: with another language should show it only once all of its texts are there', async () => {
  const { start } = usePreferences();

  await start();

  expect(steps).toEqual(['load de', 'load first de', 'loaded de', 'loaded first de', 'show de']);
});

it('SPR-02 AK5: with the first texts of a language missing should not show the language', async () => {
  hasFirstTexts = false;
  const { start } = usePreferences();

  await expect(start()).rejects.toThrow('missing');

  expect(steps).not.toContain('show de');
});

it('PER-06 AK1: with a scheme saved at the account should apply it to the page', async () => {
  const { start } = usePreferences();

  await start();

  expect(colorMode.preference).toBe('dark');
});

it('PER-06 AK1: with a change that cannot be saved should return to the former scheme', async () => {
  const { start, change } = usePreferences();
  await start();
  vi.mocked(routes.savePreferences).mockRejectedValue(new Error('offline'));

  await expect(change({ colorScheme: 'light' })).rejects.toThrow('offline');

  expect(colorMode.preference).toBe('dark');
});
