import type { Me, Preferences } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { senderHeaders } from '../api/request';
import * as routes from '../api/routes';
import {
  changePreferences,
  currentMe,
  forgetSession,
  refreshSessionEnd,
  showOrganization,
  startSession,
  suggestLanguage,
} from './session';
import { whenPersonLeaves } from './tab-memory';

vi.mock('../api/routes');

const preferences = { language: null, colorScheme: 'system', showOwnPointer: true } as Preferences;
const me = { role: 'member', preferences } as Me;
const targets = {
  setLanguage: vi.fn(async () => undefined),
  setColorScheme: vi.fn(),
  notKept: vi.fn(),
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('navigator', { languages: ['de-DE'] });
  vi.mocked(routes.loadMe).mockResolvedValue(me);
  forgetSession();
  return async () => {
    // A choice made before signing in waits for the next session.
    vi.mocked(routes.savePreferences).mockResolvedValue(preferences);
    await startSession(targets);
    vi.unstubAllGlobals();
  };
});

it('SPR-02 AK3: with a language saved at the account should apply it on this device', async () => {
  vi.mocked(routes.loadMe).mockResolvedValue({
    ...me,
    preferences: { ...preferences, language: 'en' },
  });

  await startSession(targets);

  expect(targets.setLanguage).toHaveBeenLastCalledWith('en');
});

it('SPR-02 AK1: with a browser in no offered language should show the language of the organisation', async () => {
  vi.stubGlobal('navigator', { languages: ['fr-FR'] });
  const organization = { name: 'Tool library', defaultLanguage: 'de' } as const;
  vi.mocked(routes.loadMe).mockResolvedValue({ ...me, organization });

  await startSession(targets);

  expect(targets.setLanguage).toHaveBeenLastCalledWith('de');
});

it.each([
  ['a browser in no offered language', ['fr-FR'], [['de']]],
  ['a browser in an offered language', ['en-GB'], []],
])(
  'SPR-02 AK1: with a link and %s should decide about the suggested language',
  async (_case, languages, shown) => {
    vi.stubGlobal('navigator', { languages });

    await suggestLanguage('de', targets);

    expect(targets.setLanguage.mock.calls).toEqual(shown);
  },
);

it('SPR-02 AK2: with a language chosen before should not suggest another one', async () => {
  vi.stubGlobal('navigator', { languages: ['fr-FR'] });
  await changePreferences({ language: 'en' }, targets);

  await suggestLanguage('de', targets);

  expect(targets.setLanguage).toHaveBeenLastCalledWith('en');
});

it('VWC-02 AK1: with another name of the organisation should show it at once', async () => {
  await startSession(targets);

  showOrganization({ name: 'Repair corner', defaultLanguage: 'en' });

  expect(currentMe.value?.organization?.name).toBe('Repair corner');
});

it('ZUG-03 AK2: with a session should send changes for this person until it is forgotten', async () => {
  const person = { id: '00000000-0000-4000-8000-000000000001' } as Me['person'];
  vi.mocked(routes.loadMe).mockResolvedValue({ ...me, person });

  await startSession(targets);
  const during = senderHeaders();
  forgetSession();

  expect(during).toEqual({ 'x-zukumi-person': person.id });
  expect(senderHeaders()).toEqual({});
});

it('SPR-02 AK2: with a language chosen before signing in should save it at the account', async () => {
  const saved = { ...preferences, language: 'en' } as const;
  vi.mocked(routes.savePreferences).mockResolvedValue(saved);
  await changePreferences({ language: 'en' }, targets);

  await startSession(targets);

  expect(routes.savePreferences).toHaveBeenCalledExactlyOnceWith({ language: 'en' });
  expect(currentMe.value?.preferences.language).toBe('en');
});

it('SPR-02 AK2: with a choice made before signing in should open the page without waiting for it to be saved', async () => {
  vi.mocked(routes.savePreferences).mockReturnValue(new Promise(() => undefined));
  await changePreferences({ language: 'en', colorScheme: 'dark' }, targets);

  await startSession(targets);

  expect(currentMe.value?.preferences).toMatchObject({ language: 'en', colorScheme: 'dark' });
  expect(targets.setLanguage).toHaveBeenLastCalledWith('en');
  expect(targets.setColorScheme).toHaveBeenLastCalledWith('dark');
});

it('SPR-02 AK2: with a choice made before signing in that cannot be saved should open the page and say so', async () => {
  vi.mocked(routes.savePreferences).mockRejectedValue(new Error('offline'));
  await changePreferences({ colorScheme: 'dark' }, targets);

  await startSession(targets);

  await vi.waitFor(() => {
    expect(targets.notKept).toHaveBeenCalledExactlyOnceWith(new Error('offline'));
  });
  expect(currentMe.value?.preferences.colorScheme).toBe('system');
});

it('PER-06 AK1: with another colour scheme should apply it before it is saved', async () => {
  await startSession(targets);
  vi.mocked(routes.savePreferences).mockReturnValue(new Promise(() => undefined));

  void changePreferences({ colorScheme: 'dark' }, targets);

  expect(targets.setColorScheme).toHaveBeenLastCalledWith('dark');
});

it('with two quick changes should keep the second while the first is being saved', async () => {
  await startSession(targets);
  const answers = [Promise.withResolvers<Preferences>(), Promise.withResolvers<Preferences>()];
  for (const { promise } of answers) {
    vi.mocked(routes.savePreferences).mockReturnValueOnce(promise);
  }
  const first = changePreferences({ colorScheme: 'dark' }, targets);
  void changePreferences({ showOwnPointer: false }, targets);

  answers[0]?.resolve({ ...preferences, colorScheme: 'dark' });
  await first;

  expect(currentMe.value?.preferences).toMatchObject({
    colorScheme: 'dark',
    showOwnPointer: false,
  });
});

it('with one of two changes refused should take back only that one', async () => {
  await startSession(targets);
  vi.mocked(routes.savePreferences)
    .mockRejectedValueOnce(new Error('offline'))
    .mockReturnValueOnce(new Promise(() => undefined));
  const refused = changePreferences({ colorScheme: 'dark' }, targets);
  void changePreferences({ showOwnPointer: false }, targets);

  await expect(refused).rejects.toThrow('offline');

  expect(currentMe.value?.preferences).toMatchObject({
    colorScheme: 'system',
    showOwnPointer: false,
  });
});

it('with a change that cannot be saved should return to the former value and report it', async () => {
  await startSession(targets);
  vi.mocked(routes.savePreferences).mockRejectedValue(new Error('offline'));

  const change = changePreferences({ colorScheme: 'dark' }, targets);

  await expect(change).rejects.toThrow('offline');
  expect(currentMe.value?.preferences.colorScheme).toBe('system');
  expect(targets.setColorScheme).toHaveBeenLastCalledWith('system');
});

it('PER-06 AK1: with a colour scheme chosen before signing in should apply it without another language', async () => {
  await changePreferences({ colorScheme: 'dark' }, targets);

  expect(targets.setColorScheme).toHaveBeenLastCalledWith('dark');
  expect(targets.setLanguage).not.toHaveBeenCalled();
  expect(routes.savePreferences).not.toHaveBeenCalled();
});

it.each([
  ['saved', (): Promise<Preferences> => Promise.resolve({ ...preferences, colorScheme: 'dark' })],
  ['refused', (): Promise<Preferences> => Promise.reject(new Error('offline'))],
])(
  'ZUG-03 AK1: with a change %s only after signing out should not bring the person back',
  async (_case, answer) => {
    await startSession(targets);
    vi.mocked(routes.savePreferences).mockImplementation(answer);
    const change = changePreferences({ colorScheme: 'dark' }, targets);

    forgetSession();
    await Promise.allSettled([change]);

    expect(currentMe.value).toBeNull();
    expect(targets.setColorScheme.mock.calls).toEqual([['system'], ['dark']]);
  },
);

it('VWC-02 AK1: with nobody signed in should keep nothing of the organisation', () => {
  showOrganization({ name: 'Tool library', defaultLanguage: 'de' });

  expect(currentMe.value).toBeNull();
});

it.each([
  ['the same person signed in again', 'mira', '2026-12-26T20:00:00.000Z'],
  ['somebody else signed in', 'aylin', '2026-12-26T12:00:00.000Z'],
])(
  'ZUG-03 AK2: with %s beside this page should know the right end of the session',
  async (_case, id, expected) => {
    const mira = { ...me, person: { id: 'mira' }, sessionExpiresAt: '2026-12-26T12:00:00.000Z' };
    vi.mocked(routes.loadMe).mockResolvedValue(mira as Me);
    await startSession(targets);
    const next = { ...mira, person: { id }, sessionExpiresAt: '2026-12-26T20:00:00.000Z' };
    vi.mocked(routes.loadMe).mockResolvedValue(next as Me);

    await refreshSessionEnd();

    expect(currentMe.value).toMatchObject({ person: { id: 'mira' }, sessionExpiresAt: expected });
  },
);

it('ZUG-03 AK2: with no answer about the session should keep what is known', async () => {
  vi.mocked(routes.loadMe).mockResolvedValue({ ...me, person: { id: 'mira' } } as Me);
  await startSession(targets);
  const before = currentMe.value;
  vi.mocked(routes.loadMe).mockRejectedValueOnce(new Error('offline'));

  await refreshSessionEnd();

  expect(currentMe.value).toEqual(before);
});

it('ZUG-03 AK2: with somebody else signing in on the same page should leave them nothing in memory', () => {
  const forget = vi.fn();
  const stop = whenPersonLeaves(forget);

  forgetSession();
  stop();
  forgetSession();

  expect(forget).toHaveBeenCalledOnce();
});
