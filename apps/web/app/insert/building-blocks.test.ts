import { expect, it } from 'vitest';
import enTexts from '../../i18n/locales/en.json';
import deTexts from '../../i18n/locales/de.json';
import { findItems } from '../palette/find-items';
import { buildingBlocks } from './building-blocks';

const { objects: english } = enTexts;
const { objects: german } = deTexts;

const tables = { en: english, de: german };
const listNames = { en: enTexts.board.insert.list, de: deTexts.board.insert.list };

function idsFor(language: keyof typeof tables, search: string): string[] {
  const entries = buildingBlocks.map(({ name }) => ({
    id: name,
    label: name === 'list' ? listNames[language] : name,
    words: tables[language].insert.words[name],
  }));
  return findItems(search, entries, []).map(({ id }) => id);
}

it.each([
  ['de', 'schwimmbahnen', 'lanes'],
  ['de', 'Flussdiagramm', 'lanes'],
  ['de', 'funktionsubergreifend', 'lanes'],
  ['de', 'Liste', 'list'],
  ['en', 'list', 'list'],
  ['de', 'emoji', 'sticker'],
  ['de', 'Tafel', 'kanban'],
  ['de', 'Lesezeichen', 'link_card'],
  ['de', 'url', 'link_card'],
  ['de', 'Post-it', 'note'],
  ['de', 'haftnotiz', 'note'],
  ['en', 'flowchart', 'lanes'],
  ['en', 'bookmark', 'link_card'],
  ['en', 'post-it', 'note'],
  ['de', 'Platz', 'room'],
  ['de', 'schaffen', 'room'],
  ['de', 'Spielraum', 'room'],
  ['en', 'gap', 'room'],
] as const)('ZFL-11 AK1: with the %s word "%s" should find %s', (language, search, block) => {
  expect(idsFor(language, search)).toContain(block);
});

it('ZFL-11 AK1: with an unknown word should find nothing', () => {
  expect(idsFor('en', 'spaceship')).toEqual([]);
});
