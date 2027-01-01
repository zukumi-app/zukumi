import { expect, it } from 'vitest';
import { completePreferences, preferencesPatchSchema } from '../preferences.ts';
import { levels, type Level } from './definition.ts';
import { sealedSettings, settingKeys, settings, settingSchemas, type SettingKey } from './index.ts';

/**
 * The limits keep the simpler levels simple. The section for accessibility stands apart from them, the
 * same on every level, because nobody should have to choose a level first to be able to read.
 */
const shownOn = (level: Level): SettingKey[] =>
  settingKeys
    .filter((key) => settings[key].section !== 'accessibility')
    .filter((key) => levels.indexOf(settings[key].level) <= levels.indexOf(level));

it.each([
  ['simple', 10],
  ['advanced', 16],
] as const)('PER-03: with the level %s should show at most %i settings', (level, most) => {
  expect(shownOn(level).length).toBeLessThanOrEqual(most);
});

it('PER-03 AK1: with nothing chosen yet should start on the simple level', () => {
  expect(completePreferences().level).toBe('simple');
});

it('BAR-09 AK1: with the simple level should show everything for accessibility, and nothing of it switched on', () => {
  const { largerText, strongerContrast, largerTargets, motion } = completePreferences();

  expect(sealedSettings).toEqual(['largerText', 'strongerContrast', 'largerTargets', 'motion']);
  expect(sealedSettings.map((key) => settings[key].level)).toEqual(
    sealedSettings.map(() => 'simple'),
  );
  expect([largerText, strongerContrast, largerTargets, motion]).toEqual([
    false,
    false,
    false,
    'system',
  ]);
});

it.each([
  ['nothing chosen yet', {}, 'light'],
  ['the scheme of the device chosen', { colorScheme: 'system' }, 'system'],
  ['the dark scheme chosen', { colorScheme: 'dark' }, 'dark'],
] as const)('PER-06 AK1: with %s should show the scheme %j as "%s"', (_, stored, scheme) => {
  expect(completePreferences(stored).colorScheme).toBe(scheme);
});

it('NOT-14 AK1: with nothing chosen yet should draw notes flat', () => {
  expect(completePreferences().notePaper).toBe('flat');
});

it.each(settingKeys)('PER-07 AK1: with the initial value of %s should accept it', (key) => {
  expect(settingSchemas[key].safeParse(settings[key].initial).success).toBe(true);
});

it.each(settingKeys)(
  'PER-07 AK2: with an invalid value of %s should use the initial one',
  (key) => {
    const stored: object = { [key]: { not: 'a value' } };

    expect(completePreferences(stored)[key]).toBe(settings[key].initial);
  },
);

it('PER-07 AK2: with an unknown setting should leave it out', () => {
  const stored: object = { theme: 'dark' };

  expect(completePreferences(stored)).toEqual(completePreferences());
});

const chord = { key: 'j', mod: true, shift: false, alt: false };

it.each([
  ['a chord', { note: chord }, true],
  ['no keys', { select_all: null }, true],
  ['an unknown modifier', { note: { ...chord, meta: true } }, false],
  ['a name that is no command', { 'Not a name': chord }, false],
  [
    'too many',
    Object.fromEntries(
      Array.from({ length: 101 }, (_, index) => [
        `${'a'.repeat(index % 40)}_${'b'.repeat(Math.floor(index / 40) + 1)}`,
        null,
      ]),
    ),
    false,
  ],
])('PER-05 AK1: with %s as own shortcuts should accept them: %s', (_case, shortcuts, isValid) => {
  expect(preferencesPatchSchema.safeParse({ shortcuts }).success).toBe(isValid);
});

const toolset = { name: 'Retro', tools: ['select', 'note'] };

it.each([
  ['twelve toolsets', Array.from({ length: 12 }, () => toolset), true],
  ['thirteen toolsets', Array.from({ length: 13 }, () => toolset), false],
  ['a name of spaces', [{ ...toolset, name: '  ' }], false],
  ['a name of 41 characters', [{ ...toolset, name: 'a'.repeat(41) }], false],
  ['a toolset without tools', [{ ...toolset, tools: [] }], false],
])('PER-04 AK1: with %s should accept them: %s', (_case, toolsets, isValid) => {
  expect(preferencesPatchSchema.safeParse({ toolsets }).success).toBe(isValid);
});

it.each([0, 21, 1.5])('PER-05 AK2: with a step of %d should refuse the change', (nudgeStep) => {
  expect(preferencesPatchSchema.safeParse({ nudgeStep }).success).toBe(false);
});
