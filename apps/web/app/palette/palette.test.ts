import { expect, it } from 'vitest';
import deTexts from '../../i18n/locales/de.json';
import enTexts from '../../i18n/locales/en.json';
import { findItems } from './find-items';
import { recentItems, rememberItem } from './recent-items';

const { boardParts: german } = deTexts;
const { boardParts: english } = enTexts;

const items = [
  { id: 'select_all', label: 'Alles auswählen', words: '' },
  { id: 'show_all', label: 'Alles anzeigen', words: '' },
  { id: 'wheel', label: 'Mausrad', words: 'scrollen, Zoom' },
  { id: 'zoom_in', label: 'Vergrößern', words: '' },
];
const idsFor = (search: string, recent: string[] = []) =>
  findItems(search, items, recent).map(({ id }) => id);

function memory(start: string | null = null): Pick<Storage, 'getItem' | 'setItem'> {
  let value = start;
  return {
    getItem: () => value,
    setItem: (_key, next) => {
      value = next;
    },
  };
}

it.each([
  ['auswahlen', ['select_all']],
  ['anzeigen alles', ['show_all']],
  ['ZOOM', ['wheel']],
  ['vergross', ['zoom_in']],
  ['nichts davon', []],
])('PER-11 AK1: with "%s" should find %j', (search, found) => {
  expect(idsFor(search)).toEqual(found);
});

it.each([
  ['inkognito', german],
  ['anonym', german],
  ['incognito', english],
  ['anonymous', english],
])(
  'PER-11 AK1, WRK-04: with "%s" should find hidden writing',
  (search, { commands, commandWords }) => {
    const known = Object.entries(commands).map(([id, label]) => ({
      ...{ id, label },
      words: id === 'hidden_writing' ? commandWords.hidden_writing : '',
    }));

    expect(findItems(search, known, []).map(({ id }) => id)).toEqual(['hidden_writing']);
  },
);

it('PER-11: with nothing typed should begin with what was used last', () => {
  expect(idsFor('', ['wheel', 'show_all'])).toEqual(['wheel', 'show_all', 'select_all', 'zoom_in']);
});

it('PER-11: with an item used again should remember it once and in front', () => {
  const storage = memory();

  for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'c']) rememberItem(storage, id);

  expect(recentItems(storage)).toEqual(['c', 'f', 'e', 'd', 'b']);
});

it.each(['not json', '{"a":1}', '[1]'])('with %s stored should start without a list', (stored) => {
  expect(recentItems(memory(stored))).toEqual([]);
});
