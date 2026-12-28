import { templateKeys, type Template } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import enTexts from '../../i18n/locales/en.json';
import { buildingBlocks, type BuildingBlock } from './building-blocks';
import { insertItems } from './insert-list';

const { objects: english } = enTexts;

const templates = templateKeys.map((key): Template => ({
  key,
  name: key === 'quarter' ? 'Quarterly plan' : key,
  purpose: key === 'quarter' ? 'Agree on goals' : '',
  minutes: { from: 15, to: 30 },
  people: { from: 2, to: 8 },
  activities: [],
  objects: [],
}));
const textsOf = (block: BuildingBlock) => ({ label: block, words: english.insert.words[block] });
const idsFor = (search: string) => insertItems(search, templates, textsOf).map(({ id }) => id);

it('ZFL-11 AK1: with nothing searched for should list all blocks and every template', () => {
  expect(idsFor('')).toEqual([
    ...buildingBlocks.map(({ name }) => name),
    ...templateKeys.map((key) => `template:${key}`),
  ]);
});

it.each([
  ['its name', 'quarterly'],
  ['what it is for', 'goals'],
])('ZFL-11 AK1: with %s searched for should find the template', (_case, search) => {
  const [found, ...others] = insertItems(search, templates, textsOf);

  expect(others).toEqual([]);
  expect(found).toMatchObject({
    label: 'Quarterly plan',
    what: { type: 'template', template: { key: 'quarter' } },
  });
});

it('ZFL-11 AK1: with the templates not there yet should already find the blocks', () => {
  expect(insertItems('spreadsheet', [], textsOf).map(({ id }) => id)).toEqual(['table']);
});

it('ZFL-11 AK1: with a sticky note searched for should offer the note first and then the pad', () => {
  expect(idsFor('post-it')).toEqual(['note', 'pad']);
});
