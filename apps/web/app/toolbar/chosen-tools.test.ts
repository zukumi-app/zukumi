import { expect, it } from 'vitest';
import enTexts from '../../i18n/locales/en.json';
import {
  hasToolNames,
  presetNames,
  presets,
  toolCommands,
  toolsFor,
  toolsOfPhase,
} from './chosen-tools';
import { isSameChoice, moved } from './moving-tools';

const namesOf = (...given: Parameters<typeof toolsFor>) =>
  toolsFor(...given).map(({ name }) => name);

it('PER-03: with nothing chosen should show all tools, whatever the level', () => {
  expect(toolsFor(null)).toEqual(toolCommands);
  expect(toolCommands.filter(({ level }) => level !== 'simple')).toEqual([]);
});

it('PER-03: with a choice of tools should show them in their order', () => {
  expect(namesOf(['select', 'text', 'hand'])).toEqual(['select', 'text', 'hand']);
});

it('WRK-02 AK2: with tools given for a phase should show only these and the way back', () => {
  expect(toolsOfPhase(['note']).map(({ name }) => name)).toEqual(['select', 'note']);
});

it('with a choice without the way back to selecting should add it', () => {
  expect(namesOf(['note'])).toEqual(['select', 'note']);
});

it('PER-07 AK2: with a tool that no longer exists should leave it out', () => {
  expect(namesOf(['select', 'magic_wand'])).toEqual(['select']);
});

it.each(presetNames)(
  'PER-04 AK1: with the toolset "%s" should only name existing tools',
  (name) => {
    const known = toolCommands.map((tool) => tool.name);

    expect(known).toEqual(expect.arrayContaining([...presets[name]]));
  },
);

it.each([
  ['b', 1, ['a', 'c', 'b']],
  ['b', -1, ['b', 'a', 'c']],
  ['a', -1, ['a', 'b', 'c']],
  ['c', 1, ['a', 'b', 'c']],
] as const)('PER-03: with "%s" moved by %i should return %j', (name, by, tools) => {
  expect(moved(['a', 'b', 'c'], name, by)).toEqual(tools);
});

it.each([
  ['by_level', 'simple', true],
  ['by_level', 'advanced', false],
  ['by_level', 'expert', false],
  ['always', 'simple', true],
  ['always', 'expert', true],
  ['never', 'simple', false],
  ['never', 'expert', false],
] as const)(
  'PER-02 AK5: with names "%s" on the level "%s" should show them: %s',
  (labels, level, isShown) => {
    expect(hasToolNames(labels, level)).toBe(isShown);
  },
);

it('PER-04 AK1: with the same tools in another order should count as another choice', () => {
  expect(isSameChoice(['select', 'note'], ['select', 'note'])).toBe(true);
  expect(isSameChoice(['select', 'note'], ['note', 'select'])).toBe(false);
});

it('PER-03: with any tool in the toolbar should have its name with the first texts of a board', () => {
  const unnamed = toolCommands.filter(({ name }) => !(name in enTexts.board.commands));

  expect(unnamed).toEqual([]);
});
