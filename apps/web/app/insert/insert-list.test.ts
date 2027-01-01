import { expect, it } from 'vitest';
import enTexts from '../../i18n/locales/en.json';
import { toolCommands, toolsFor } from '../toolbar/chosen-tools';
import { buildingBlocks, isUseful, type BuildingBlock } from './building-blocks';
import { insertItems } from './insert-list';

const { objects: english } = enTexts;

const textsOf = (block: BuildingBlock) => ({ label: block, words: english.insert.words[block] });
const barOf = (...given: Parameters<typeof toolsFor>) =>
  toolsFor(...given).map(({ action }) => action.tool);
const idsFor = (search: string, bar: readonly string[] = barOf(null)) =>
  insertItems(search, textsOf, bar).map(({ id }) => id);

it.each([[null], [['select', 'note', 'frame']]])(
  'ZFL-11 AK1: with the tools %j should list every tool either in the toolbar or here',
  (chosen) => {
    const bar = barOf(chosen);
    const listed = idsFor('', bar);

    expect(listed.filter((id) => bar.some((tool) => tool === id))).toEqual([]);
    expect([...bar, ...listed].toSorted()).toEqual(
      ['select', ...buildingBlocks.map(({ name }) => name)].toSorted(),
    );
  },
);

it('ZFL-11 AK1: with every tool should know a place for it outside of the toolbar', () => {
  const names = buildingBlocks.map(({ name }) => name);

  expect(names).toEqual(
    expect.arrayContaining(
      toolCommands.map(({ action }) => action.tool).filter((tool) => tool !== 'select'),
    ),
  );
});

it.each([
  ['document', false, false],
  ['document', true, true],
  ['table', false, true],
] as const)(
  'with "%s" and plugins switched on: %s should be useful: %s',
  (block, isOn, expected) => {
    expect(isUseful(block, () => isOn)).toBe(expected);
  },
);

it('with only the plugin for code switched on should offer a document as well', () => {
  expect(isUseful('document', (plugin) => plugin === 'code')).toBe(true);
});

it('PER-03: with tools taken out of the toolbar should list them in their usual place', () => {
  expect(idsFor('', barOf(['select', 'text'])).slice(0, 4)).toEqual([
    'note',
    'shape',
    'stroke',
    'template',
  ]);
});

it('ZFL-11 AK1: with a tool of the toolbar searched for should find it and say where it is', () => {
  expect(insertItems('post-it', textsOf, ['note'])).toMatchObject([
    { id: 'note', isInBar: true },
    { id: 'pad', isInBar: false },
  ]);
});

it('ZFL-11 AK1: with another usual word searched for should find the block', () => {
  expect(idsFor('spreadsheet')).toEqual(['table']);
});

it.each(['template', 'blueprint'])(
  'ZFL-11 AK1: with "%s" searched for should find the one entry that leads to all templates',
  (search) => {
    expect(idsFor(search)).toEqual(['template']);
  },
);
