import { expect, it } from 'vitest';
import {
  completePreferences,
  preferencesPatchSchema,
  preferencesReplySchema,
  preferencesSchema,
  type StoredPreferences,
} from './preferences.ts';

/** What another version has stored does not follow the types of this one. */
function storedElsewhere(content: object): StoredPreferences {
  const stored: StoredPreferences = {};
  return Object.assign(stored, content);
}

it('with nothing stored should return valid defaults', () => {
  const preferences = completePreferences();

  expect(preferencesSchema.parse(preferences)).toEqual(preferences);
  expect(preferences).toMatchObject({
    language: null,
    colorScheme: 'system',
    wheel: 'pan',
    toolDefaults: {
      note: { format: 'normal', scale: 1, color: 'straw' },
      text: { fontSize: 26, color: 'ink' },
      shape: { variant: 'rectangle', fill: 'white' },
    },
  });
});

it('with preferences stored before a key existed should add only the missing ones', () => {
  const stored: StoredPreferences = {
    language: 'de',
    showOwnPointer: false,
    toolDefaults: { note: { color: 'mint' } },
  };

  const preferences = completePreferences(stored);

  expect(preferencesSchema.safeParse(preferences).success).toBe(true);
  expect(preferences).toEqual({
    ...completePreferences(),
    language: 'de',
    showOwnPointer: false,
    toolDefaults: {
      ...completePreferences().toolDefaults,
      note: { format: 'normal', scale: 1, color: 'mint' },
    },
  });
});

it('BRD-10 AK7: with an unknown view of the overview stored should choose by itself, and keep a known one', () => {
  const stored = storedElsewhere({ overviewLayout: 'cloud' });

  expect(completePreferences(stored).overviewLayout).toBe('automatic');
  expect(completePreferences({ overviewLayout: 'tiles' }).overviewLayout).toBe('tiles');
  expect(completePreferences({ overviewLayout: 'list' }).overviewLayout).toBe('list');
});

it('WRK-03 AK3: with preferences stored before the timer had a sound should let it be heard', () => {
  const known = Object.entries(completePreferences()).filter(([name]) => name !== 'timerSound');
  const stored = storedElsewhere(Object.fromEntries(known));

  expect(completePreferences(stored).timerSound).toBe(true);
});

it('WRK-03 AK3: with the sound of the timer switched off should keep it off', () => {
  expect(completePreferences({ timerSound: false }).timerSound).toBe(false);
});

it('with everything stored should keep every choice', () => {
  const { toolDefaults, ...defaults } = completePreferences();
  const chosen = {
    ...defaults,
    wheel: 'zoom' as const,
    announceOthers: false,
    toolDefaults: { ...toolDefaults, text: { fontSize: 40, color: 'brick' as const } },
  };

  expect(completePreferences(chosen)).toEqual(chosen);
});

it.each([{ colorScheme: 'dark' }, { wheel: 'zoom' }])(
  'with %j should accept the change without adding anything',
  (body) => {
    expect(preferencesPatchSchema.parse(body)).toEqual(body);
  },
);

it.each([{ colorScheme: 'sepia' }, { theme: 'dark' }, { language: undefined }, { wheel: 'spin' }])(
  'with %j should refuse the change of preferences',
  (body) => {
    expect(preferencesPatchSchema.safeParse(body).success).toBe(false);
  },
);

it.each([
  ['an unknown colour scheme', { colorScheme: 'sepia' }],
  ['a number as switch', { showOwnPointer: 1 }],
  ['a shape that no longer exists', { recentShapes: ['cloud'] }],
  ['an unknown colour of a tool', { toolDefaults: { note: { color: 'neon' } } }],
  ['a tool without choices', { toolDefaults: { shape: null } }],
  ['a setting that no longer exists', { darkMode: true }],
])('PER-07 AK2: with %s stored should use the default instead', (_, content) => {
  const stored = storedElsewhere(content);

  expect(completePreferences(stored)).toEqual(completePreferences());
});

it('PER-07 AK2: with one invalid value stored should keep all others', () => {
  const stored = storedElsewhere({ wheel: 'zoom', colorScheme: 'sepia' });

  expect(completePreferences(stored)).toEqual({ ...completePreferences(), wheel: 'zoom' });
});

it('ZUS-06 AK1: with an answer that knows more settings and kinds should read what it understands', () => {
  const current = { ...completePreferences(), wheel: 'zoom' as const };
  const answer = {
    ...current,
    theme: 'paper',
    colorScheme: 'sepia',
    notifications: { ...current.notifications, mention: false, later_kind: false },
  };

  const read = preferencesReplySchema.parse(answer);

  expect(read).toMatchObject({ wheel: 'zoom', colorScheme: 'system' });
  // Kept, so that a change of another kind sends it back unharmed.
  expect(read.notifications).toEqual(answer.notifications);
  expect(read).not.toHaveProperty('theme');
});

it('ZUS-06 AK1: with a change of an older tab should add nothing it does not know', () => {
  expect(preferencesPatchSchema.parse({ motion: 'reduced' })).toEqual({ motion: 'reduced' });
});

it('ZUS-06 AK1: with only some kinds of notifications changed should accept it', () => {
  const patch = { notifications: { reply: false } };

  expect(preferencesPatchSchema.parse(patch)).toEqual(patch);
});
