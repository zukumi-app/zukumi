import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { keysOf } from '@zukumi/model';
import { expect, it } from 'vitest';
import { switchesInUse } from '../selection/text-style';
import { offeredSwitches } from '../writing/offered-switches';
import { isOffered, optionLevels } from './option-levels';

const options = keysOf(optionLevels);
const offeredOn = (level: 'simple' | 'advanced' | 'expert') =>
  options.filter((option) => isOffered(option, level));

it('PER-03 AK1: with each level should offer more options and with the highest all of them', () => {
  expect(offeredOn('simple')).toEqual([]);
  expect(offeredOn('advanced')).toEqual([
    'freeChoice',
    'opacity',
    'lineWidth',
    'lineStyle',
    'lineHabits',
    'textAlignment',
    'textLines',
    'captionDirection',
    'frameLook',
  ]);
  expect(offeredOn('expert')).toEqual(options);
});

it.each(options)('PER-03 AK3: with "%s" in use should offer it on every level', (option) => {
  expect(isOffered(option, 'simple', true)).toBe(true);
});

it('PER-03 AK3: with an underlined text should offer that switch beside the usual ones', () => {
  const switches = offeredSwitches(
    (option, isInUse) => isOffered(option, 'simple', isInUse),
    ['underline'],
  );

  expect(switches).toEqual(['bold', 'italic', 'underline']);
});

it('PER-03 AK3: with only some words struck through should offer that switch as well', () => {
  const look = { bold: false, italic: true, underline: false, strike: 'mixed' } as const;

  const switches = offeredSwitches(
    (option, isInUse) => isOffered(option, 'simple', isInUse),
    switchesInUse({ switches: look, color: null }),
  );

  expect(switches).toEqual(['bold', 'italic', 'strike']);
});

/** What may know a level: the list, commands with their menu, the settings and what they show. */
const knowing = [
  'board/view/person.ts',
  'board/view/toolbar-habits.ts',
  'commands/command.ts',
  'commands/index.ts',
  'commands/object-menu.ts',
  'selection/ObjectMenu.vue',
  'settings/MySpace.vue',
  'settings/level.ts',
  'settings/option-levels.ts',
  'settings/setting-list.ts',
  'settings/use-offered.ts',
  'toolbar/chosen-tools.ts',
];

it('PER-03: with an option of a bar should decide about its level only in the list', () => {
  const app = join(import.meta.dirname, '..');
  const others = readdirSync(app, { recursive: true, encoding: 'utf8' })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => /\.(ts|vue)$/.test(path) && !/\.test\.ts$|test-support/.test(path))
    .filter((path) => !knowing.includes(path))
    .filter((path) =>
      /settings\/level'|'(simple|advanced|expert)'/.test(readFileSync(join(app, path), 'utf8')),
    );

  expect(others).toEqual([]);
});
