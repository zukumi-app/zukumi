import { completePreferences, sections, settingKeys, type SettingKey } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { nameKeyOf } from './place-name';
import {
  findSettings,
  hiddenButActive,
  initialValues,
  isShownOn,
  offeredSettings,
  settingsAt,
  settingsIn,
  showsOwnPointer,
  valuesOf,
} from './setting-list';

it('PER-03 AK2: with a changed setting above the level should name it as hidden but active', () => {
  const preferences = { ...completePreferences(), timerSound: false, wheel: 'zoom' as const };

  expect(hiddenButActive(preferences)).toEqual(['wheel', 'timerSound']);
  expect(hiddenButActive({ ...preferences, level: 'advanced' })).toEqual(['wheel']);
  expect(hiddenButActive({ ...preferences, level: 'expert' })).toEqual([]);
});

it('PER-03: with a higher level should show everything of the lower ones', () => {
  const shownOn = (level: 'simple' | 'advanced' | 'expert') =>
    settingKeys.filter((key) => isShownOn(key, level));

  expect(shownOn('advanced')).toEqual(expect.arrayContaining(shownOn('simple')));
  expect(shownOn('expert')).toEqual(settingKeys);
});

it('ZUS-02 AK5: with hidden pointers not allowed should offer every setting but that one', () => {
  const others = settingKeys.filter((key) => key !== 'showOwnPointer');

  expect(offeredSettings({ mayHidePointer: false })).toEqual(others);
  expect(offeredSettings({ mayHidePointer: true })).toEqual(settingKeys);
  expect(offeredSettings(null)).toEqual(settingKeys);
});

it.each([
  ['hidden by the person', true, false, false],
  ['hidden, but not allowed', false, false, true],
  ['shown', true, true, true],
])(
  'with the own pointer %s should follow the organization first',
  (...[, may, wants, expected]) => {
    const preferences = { ...completePreferences(), showOwnPointer: wants };

    expect(showsOwnPointer({ mayHidePointer: may, preferences })).toBe(expected);
  },
);

const words: Partial<Record<SettingKey, string[]>> = {
  wheel: ['Mausrad', 'Trackpad, Zoom'],
  nudgeStep: ['Schrittweite der Pfeiltasten', 'Größe, Raster'],
};
const search = (query: string) => findSettings(query, (key) => words[key] ?? []);

it.each([
  ['mausrad', ['wheel']],
  ['  Zoom  Maus ', ['wheel']],
  ['GROSSE', ['nudgeStep']],
  ['große', ['nudgeStep']],
  ['mausrad raster', []],
  [' ', []],
])('PER-03 AK4: with "%s" should find %j on every level', (query, found) => {
  expect(search(query)).toEqual(found);
});

it.each([
  ['toolbar', 'mySpace.section.toolbar', settingsIn('toolbar')],
  ['accessibility', 'mySpace.section.accessibility', settingsIn('accessibility')],
  ['shortcuts', 'settings.shortcuts.label', ['shortcuts']],
  ['colorScheme', 'settings.colorScheme.label', ['colorScheme']],
] as const)(
  'PER-03 AK4: with a way to "%s" should name it and lead to its settings',
  (...given) => {
    const [place, name, keys] = given;

    expect(nameKeyOf(place)).toBe(name);
    expect(settingsAt(place)).toEqual(keys);
  },
);

it('PER-03 AK4: with any code should lead to at least one setting', () => {
  const codes = [...sections, ...settingKeys];

  expect(new Set(codes).size).toBe(codes.length);
  expect(codes.filter((code) => settingsAt(code).length === 0)).toEqual([]);
});

it('PER-01 AK2: with settings to reset should return their initial values only', () => {
  expect(initialValues(['wheel', 'colorScheme'])).toEqual({ wheel: 'pan', colorScheme: 'light' });
});

it('PER-01 AK2: with the overview reset should let it choose by itself again', () => {
  const chosen = { overviewLayout: 'list', overviewTeams: 'always' } as const;

  const values = { ...completePreferences(), ...chosen, ...initialValues(settingsIn('overview')) };

  expect(values).toMatchObject({ overviewLayout: 'automatic', overviewTeams: 'automatic' });
});

it('PER-01 AK2: with a section to undo should take the current values of exactly its settings', () => {
  const preferences = { ...completePreferences(), wheel: 'zoom' as const };
  const names = sections.flatMap((section) => settingsIn(section));

  const values = valuesOf(['wheel', 'nudgeStep'], preferences);

  expect(names.toSorted()).toEqual([...settingKeys].toSorted());
  expect(values).toEqual({ wheel: 'zoom', nudgeStep: preferences.nudgeStep });
});
