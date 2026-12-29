import { expect, it } from 'vitest';
import enTexts from '../../i18n/locales/en.json';
import { buildingBlocks, type BuildingBlock } from './building-blocks';
import { insertItems } from './insert-list';

const { objects: english } = enTexts;

const textsOf = (block: BuildingBlock) => ({ label: block, words: english.insert.words[block] });
const idsFor = (search: string) => insertItems(search, textsOf).map(({ id }) => id);

it('ZFL-11 AK1: with nothing searched for should list all blocks and nothing else', () => {
  expect(idsFor('')).toEqual(buildingBlocks.map(({ name }) => name));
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

it('ZFL-11 AK1: with a sticky note searched for should offer the note first and then the pad', () => {
  expect(idsFor('post-it')).toEqual(['note', 'pad']);
});
