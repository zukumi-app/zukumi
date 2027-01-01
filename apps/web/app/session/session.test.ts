import type { Preferences } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { senderHeaders } from '../api/request';
import * as routes from '../api/routes';
import { dismissAllNotices, notices, showNotice } from '../notice/notices';
import { isPluginOn } from './plugins';
import {
  changePreferences,
  currentMe,
  forgetSession,
  refreshSession,
  showOrganization,
  startSession,
  suggestLanguage,
} from './session';
import { whenPersonLeaves } from './tab-memory';
import { preferencesOf, meOf, personOf } from './test-support';

vi.mock('../api/routes');

const preferences = preferencesOf({ language: null, colorScheme: 'system', showOwnPointer: true });
const me = meOf({ role: 'member', preferences });
const targets = {
  setLanguage: vi.fn(() => Promise.resolve()),
  setColorScheme: vi.fn(),
  notKept: vi.fn(),
};

beforeEach(() => {
  vi.resetAllMocks();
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

it('SPR-02 AK1: with no language chosen should show the one of the organisation', async () => {
  const organization = { name: 'Tool library', defaultLanguage: 'de' } as const;
  vi.mocked(routes.loadMe).mockResolvedValue({ ...me, organization });

  await startSession(targets);

  expect(targets.setLanguage).toHaveBeenLastCalledWith('de');
});

it('SPR-02 AK1: with nothing chosen by anybody should show English, whatever the browser asks for', async () => {
  vi.stubGlobal('navigator', { languages: ['de-DE'] });
  vi.mocked(routes.loadMe).mockResolvedValue({ ...me, organization: null });

  await startSession(targets);

  expect(targets.setLanguage.mock.calls).toEqual([['en']]);
});

it('SPR-02 AK1: with a link should show the suggested language to whoever has chosen none', async () => {
  const show = vi.fn(() => Promise.resolve());

  await suggestLanguage('de', show);

  expect(show.mock.calls).toEqual([['de']]);
});

it('SPR-02 AK2: with a language chosen before should not suggest another one', async () => {
  await changePreferences({ language: 'en' }, targets);

  const show = vi.fn(() => Promise.resolve());

  await suggestLanguage('de', show);

  expect(show).not.toHaveBeenCalled();
  expect(targets.setLanguage).toHaveBeenLastCalledWith('en');
});

it('VWC-02 AK1: with another name of the organisation should show it at once', async () => {
  await startSession(targets);

  showOrganization({ name: 'Repair corner', defaultLanguage: 'en' });

  expect(currentMe.value?.organization?.name).toBe('Repair corner');
});

it('ZUG-03 AK2: with a session should send changes for this person until it is forgotten', async () => {
  const person = personOf({ id: '00000000-0000-4000-8000-000000000001' });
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

  await vi.waitFor(() => {
    expect(routes.savePreferences).toHaveBeenCalledExactlyOnceWith({ language: 'en' });
  });
  expect(currentMe.value?.preferences.language).toBe('en');
});

it('SPR-02 AK2: with a choice made before signing in should open the page without waiting for it to be saved', async () => {
  vi.mocked(routes.savePreferences).mockReturnValue(Promise.withResolvers<never>().promise);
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
  vi.mocked(routes.savePreferences).mockReturnValue(Promise.withResolvers<never>().promise);

  void changePreferences({ colorScheme: 'dark' }, targets);

  expect(targets.setColorScheme).toHaveBeenLastCalledWith('dark');
});

it('PER-05 AK2: with a choice made just before the page is left should have sent it, whatever still loads', async () => {
  await startSession(targets);
  targets.setLanguage.mockReturnValueOnce(Promise.withResolvers<never>().promise);
  vi.mocked(routes.savePreferences).mockResolvedValue(preferences);

  void changePreferences({ timerSound: false }, targets);

  await vi.waitFor(() => {
    expect(routes.savePreferences).toHaveBeenCalledExactlyOnceWith({ timerSound: false });
  });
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
    .mockReturnValueOnce(Promise.withResolvers<never>().promise);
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
    const mira = {
      ...me,
      person: personOf({ id: 'mira' }),
      sessionExpiresAt: '2026-12-26T12:00:00.000Z',
    };
    vi.mocked(routes.loadMe).mockResolvedValue(mira);
    await startSession(targets);
    const next = {
      ...mira,
      person: personOf({ id }),
      sessionExpiresAt: '2026-12-26T20:00:00.000Z',
    };
    vi.mocked(routes.loadMe).mockResolvedValue(next);

    await refreshSession();

    expect(currentMe.value).toMatchObject({ person: { id: 'mira' }, sessionExpiresAt: expected });
  },
);

it('with another rule about pointers should take it over and keep the choice of the person', async () => {
  const mira = meOf({ ...me, person: personOf({ id: 'mira' }) });
  vi.mocked(routes.loadMe).mockResolvedValue(mira);
  await startSession(targets);
  const before = currentMe.value?.preferences;
  vi.mocked(routes.loadMe).mockResolvedValue({ ...mira, mayHidePointer: false });

  await refreshSession();

  expect(currentMe.value).toMatchObject({ mayHidePointer: false, preferences: before });
});

it('with a plugin switched on by the administration should know it without signing in again', async () => {
  const mira = meOf({ ...me, person: personOf({ id: 'mira' }) });
  vi.mocked(routes.loadMe).mockResolvedValue(mira);
  await startSession(targets);
  const before = isPluginOn('markdown');
  vi.mocked(routes.loadMe).mockResolvedValue({ ...mira, plugins: ['markdown', 'newer'] });

  await refreshSession();

  expect([before, isPluginOn('markdown')]).toEqual([false, true]);
});

it('with an older answer arriving last should leave a plugin switched off', async () => {
  const mira = meOf({ ...me, person: personOf({ id: 'mira' }), plugins: ['markdown'] });
  vi.mocked(routes.loadMe).mockResolvedValue(mira);
  await startSession(targets);
  const older = Promise.withResolvers<typeof mira>();
  vi.mocked(routes.loadMe).mockReturnValueOnce(older.promise);
  const refreshing = refreshSession();
  vi.mocked(routes.loadMe).mockResolvedValue({ ...mira, plugins: [] });
  await refreshSession();

  older.resolve(mira);
  await refreshing;

  expect(isPluginOn('markdown')).toBe(false);
});

it('with the newer question unanswered should take the older answer', async () => {
  const mira = meOf({ ...me, person: personOf({ id: 'mira' }), plugins: ['markdown'] });
  vi.mocked(routes.loadMe).mockResolvedValue(mira);
  await startSession(targets);
  const older = Promise.withResolvers<typeof mira>();
  vi.mocked(routes.loadMe).mockReturnValueOnce(older.promise);
  const refreshing = refreshSession();
  vi.mocked(routes.loadMe).mockRejectedValueOnce(new Error('offline'));
  await refreshSession();

  older.resolve({ ...mira, plugins: [] });
  await refreshing;

  expect(isPluginOn('markdown')).toBe(false);
});

it('ZUG-03 AK2: with no answer about the session should keep what is known', async () => {
  vi.mocked(routes.loadMe).mockResolvedValue(meOf({ ...me, person: personOf({ id: 'mira' }) }));
  await startSession(targets);
  const before = currentMe.value;
  vi.mocked(routes.loadMe).mockRejectedValueOnce(new Error('offline'));

  await refreshSession();

  expect(currentMe.value).toEqual(before);
});

it('ZUG-03 AK1: with the person gone should leave none of their notices to the next one', async () => {
  await startSession(targets);
  showNotice({ text: 'Plan', stays: true, outlivesBoard: true });

  forgetSession();

  expect(notices.value).toEqual([]);
});

it('ZUG-03 AK1: with a notice on the sign-in page should keep it while somebody signs in', () => {
  showNotice({ text: 'Something may be left in this browser', stays: true });

  forgetSession();

  expect(notices.value).toHaveLength(1);
  dismissAllNotices();
});

it('ZUG-03 AK2: with somebody else signing in on the same page should leave them nothing in memory', () => {
  const forget = vi.fn<() => void>();
  const stop = whenPersonLeaves(forget);

  forgetSession();
  stop();
  forgetSession();

  expect(forget).toHaveBeenCalledOnce();
});

it.each([
  ['saved', (): Promise<Preferences> => Promise.resolve({ ...preferences, colorScheme: 'dark' })],
  ['refused', (): Promise<Preferences> => Promise.reject(new Error('offline'))],
])(
  'ZUG-03 AK1: with a change %s only after somebody else has signed in should leave their settings alone',
  async (_case, answer) => {
    await startSession(targets);
    const first = Promise.withResolvers<undefined>();
    vi.mocked(routes.savePreferences).mockImplementation(async () => {
      await first.promise;
      return answer();
    });
    const both = [
      changePreferences({ colorScheme: 'dark' }, targets),
      changePreferences({ showOwnPointer: false }, targets),
    ];
    await vi.waitUntil(() => vi.mocked(routes.savePreferences).mock.calls.length > 0);
    forgetSession();
    const next = meOf({ person: personOf({ id: 'jonas' }), preferences });
    vi.mocked(routes.loadMe).mockResolvedValue(next);
    await startSession(targets);

    first.resolve(undefined);
    await Promise.allSettled(both);

    expect(routes.savePreferences).toHaveBeenCalledOnce();
    expect(currentMe.value).toEqual(next);
    expect(targets.setColorScheme).toHaveBeenLastCalledWith('system');
  },
);
