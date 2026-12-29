import { beforeEach, expect, it, vi } from 'vitest';
import * as routes from '../api/routes';
import { pluralRules } from '../../i18n/plural-forms';
import { takeEarlyChoice } from '../session/early-choice';
import { currentMe, forgetSession } from '../session/session';
import type { Table } from '../texts/loaded-areas';
import { Messages } from '../texts/messages';
import { languageIn } from '../texts/language-cookie';
import { usePreferences } from './usePreferences';
import { preferencesOf, meOf } from '../session/test-support';

vi.mock('../api/routes');

const preferences = preferencesOf({ language: 'de', colorScheme: 'dark' });
const steps: string[] = [];
const colorMode = { preference: 'system' };
let hasFirstTexts = true;

async function loadFirstTexts(): Promise<Table> {
  steps.push('load first de');
  await Promise.resolve();
  if (!hasFirstTexts) throw new Error('The first texts are missing');
  steps.push('loaded first de');
  return {};
}

beforeEach(() => {
  vi.mocked(routes.savePreferences).mockReset();
  steps.length = 0;
  hasFirstTexts = true;
  colorMode.preference = 'system';
  forgetSession();
  vi.mocked(routes.loadMe).mockResolvedValue(meOf({ role: 'member', preferences }));
  vi.stubGlobal('useProblemText', () => () => 'the usual words');
  vi.stubGlobal('document', { cookie: '' });
  vi.stubGlobal('useColorMode', () => colorMode);
  vi.stubGlobal('useNuxtApp', () => ({
    $areas: {
      prepare: async (language: string) => {
        steps.push(`load ${language}`);
        await Promise.resolve();
        steps.push(`loaded ${language}`);
      },
    },
    $i18n: new Messages(
      {
        start: new Map([
          ['de', [loadFirstTexts]],
          ['en', []],
        ]),
        rules: pluralRules,
        keep: (language) => {
          steps.push(`show ${language}`);
        },
        missing: () => undefined,
      },
      'en',
    ),
  }));
  return () => {
    takeEarlyChoice();
    vi.unstubAllGlobals();
  };
});

it('SPR-02 AK5: with another language should show it only once all of its texts are there', async () => {
  const { start } = usePreferences();

  await start();

  expect(steps).toEqual([
    ...['load de', 'load first de', 'loaded de', 'loaded first de'],
    ...['load de', 'loaded de', 'show de'],
  ]);
});

it('SPR-02 AK5: with the first texts of a language missing should not show the language', async () => {
  hasFirstTexts = false;
  const { start } = usePreferences();

  await expect(start()).rejects.toThrow('missing');

  expect(steps).not.toContain('show de');
});

it('SPR-02 AK5: with the texts of a chosen language missing should keep the former one everywhere', async () => {
  vi.mocked(routes.loadMe).mockResolvedValue(
    meOf({ role: 'member', preferences: { ...preferences, language: 'en' } }),
  );
  hasFirstTexts = false;
  const { start, change } = usePreferences();
  await start();
  steps.length = 0;

  await expect(change({ language: 'de' })).rejects.toThrow('missing');

  expect(routes.savePreferences).not.toHaveBeenCalled();
  expect(currentMe.value?.preferences.language).toBe('en');
  expect(languageIn(document.cookie)).toBeNull();
  expect(steps).not.toContain('show de');
});

it('SPR-02 AK5: with the texts missing before signing in should forget the choice', async () => {
  const { change } = usePreferences();
  await change({ language: 'en', colorScheme: 'dark' });
  hasFirstTexts = false;

  await expect(change({ language: 'de' })).rejects.toThrow('missing');

  expect(takeEarlyChoice()).toEqual({ language: 'en', colorScheme: 'dark' });
  expect(languageIn(document.cookie)).toBe('en');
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

it('SPR-02 AK2: with English chosen before signing in should remember it on this device', async () => {
  const { change, suggest } = usePreferences();

  await change({ language: 'en' });
  // A later visit in another tab.
  takeEarlyChoice();
  await suggest('de');

  expect(languageIn(document.cookie)).toBe('en');
  expect(steps).not.toContain('load de');
});

it('SPR-02 AK1: with nothing remembered on this device should show the suggested language without remembering it', async () => {
  const app = useNuxtApp();
  vi.stubGlobal('useNuxtApp', () => app);
  const { suggest } = usePreferences();

  await suggest('de');

  expect(app.$i18n.locale.value).toBe('de');
  expect(steps).not.toContain('show de');
  expect(languageIn(document.cookie)).toBeNull();
});
