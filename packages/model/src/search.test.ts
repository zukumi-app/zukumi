import * as fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import { convertObject } from './convert.ts';
import { captionField } from './kinds/connector.ts';
import { withProps, withText } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import type { RichText } from './rich-text.ts';
import {
  colorOf,
  excerptAround,
  filterChoices,
  matchesOf,
  searchObjects,
  writtenIn,
  type SearchFilter,
  type SearchQuery,
} from './search.ts';
import {
  alice,
  noteObject,
  objectOf,
  richText,
  shapeObject,
  testId,
} from './test-support/factories.ts';

const [first, second, third] = [testId(1), testId(2), testId(3)];
const everything: SearchFilter = { kinds: [], colors: [], labels: [] };

function written(object: BoardObject, content: RichText, field = 'text'): BoardObject {
  return withText(object, field, { generation: object.id, content, state: '' });
}

function note(...paragraphs: string[]): BoardObject {
  return written(noteObject(first), richText(...paragraphs));
}

/** The object alone, or with field, paragraph, start and end. */
function search(objects: readonly BoardObject[], query: Partial<SearchQuery>): unknown[] {
  return searchObjects(objects, { text: '', ...everything, ...query }).map(({ object, place }) =>
    place === null ? object : [object, place.field, place.paragraph, place.start, place.end],
  );
}

it('Q-05: with the same objects searched again should not prepare their texts once more', () => {
  const objects = [note('Kasse auf', 'Kasse zu'), written(noteObject(second), richText('Leim'))];
  const firstHits = search(objects, { text: 'kasse' });
  const prepared = vi.spyOn(String.prototype, 'normalize');

  const again = search(objects, { text: 'kasse' });
  const texts = prepared.mock.calls.length;
  prepared.mockRestore();

  expect(again).toEqual(firstHits);
  // Only what is looked for.
  expect(texts).toBe(1);
});

it('SVE-01 AK2: with a text changed after a search should find the new one', () => {
  search([note('Kasse')], { text: 'kasse' });

  expect(search([note('Theke')], { text: 'theke' })).toHaveLength(1);
});

it.each([
  ['another case', 'KASSE', 'Die Kasse schließen', [[4, 9]]],
  ['accents left out', 'cafe', 'Café', [[0, 4]]],
  ['accents in the query only', 'Café', 'cafe', [[0, 4]]],
  ['accents as characters of their own', 'cafe', 'Cafe\u0301!', [[0, 5]]],
  ['ss for ß', 'strasse', 'Straße', [[0, 6]]],
  ['a match that ends within ß', 'stras', 'Straße', [[0, 5]]],
  ['a match that begins within ß', 'se', 'Straße', [[4, 6]]],
  ['a Greek letter written differently at the end of a word', 'ΟΔΟΣ', 'οδοςα', [[0, 4]]],
  [
    'several places',
    'an',
    'Banane',
    [
      [1, 3],
      [3, 5],
    ],
  ],
  ['an emoji ahead', 'los', '👩‍👩‍👧 los', [[9, 12]]],
  ['spaces around the query', '  los ', 'Es geht los', [[8, 11]]],
  ['nothing alike', 'xyz', 'Kasse', []],
])('SVE-01 AK1: with %s should find the right characters', (_, text, content, ranges) => {
  expect(search([note(content)], { text })).toEqual(
    ranges.map(([start, end]) => [first, 'text', 0, start, end]),
  );
});

it('SVE-01 AK1: with text in a later paragraph should name the paragraph', () => {
  expect(search([note('one', '', 'two')], { text: 'two' })).toEqual([[first, 'text', 2, 0, 3]]);
});

it('SVE-01 AK1: with a word in several looks should find it as one', () => {
  const content: RichText = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Kas', marks: [{ type: 'bold' }] },
          { type: 'text', text: 'se' },
        ],
      },
    ],
  };

  expect(search([written(noteObject(first), content)], { text: 'kasse' })).toHaveLength(1);
});

it('SVE-01 AK1: with text in every place people write should find all of them', () => {
  const row = testId(0x91);
  const column = testId(0x92);
  const table = withProps(objectOf('table', first), {
    [`rows/${row}`]: { rank: 'V00000', height: 48 },
    [`columns/${column}`]: { rank: 'V00000', width: 90 },
  });
  const lanes = withProps(objectOf('lanes', testId(6)), {
    [`lanes/${row}`]: { rank: 'V00000', size: 200 },
  });
  const objects = [
    written(table, richText('Kasse'), `cell/${row}/${column}`),
    written(lanes, richText('Kasse'), `title/${row}`),
    written(objectOf('card', second), richText('Kasse'), 'description'),
    withProps(objectOf('card', third), { [`labels/${row}`]: 'Kasse' }),
    objectOf('image', testId(4), { alternative: 'Die Kasse' }),
    objectOf('link_card', testId(5), { url: 'https://example.com/kasse', title: 'Kasse' }),
  ];

  const hits = searchObjects(objects, { text: 'kasse', ...everything });

  expect(hits.map(({ place }) => place?.field.split('/')[0])).toEqual([
    'cell',
    'title',
    'description',
    'labels',
    'alternative',
    'url',
    'title',
  ]);
});

it('OBJ-04 AK22, SVE-01 AK1: with several texts on a connector should find each on its own', () => {
  const connector = withProps(objectOf('connector', first), {
    [`captions/${second}`]: { at: 0.2, offset: 0 },
    [`captions/${third}`]: { at: 0.8, offset: 0 },
  });
  const earlier = written(connector, richText('Holz sägen'), captionField(second));
  const both = written(earlier, richText('Holz leimen'), captionField(third));

  expect(search([both], { text: 'leimen' })).toEqual([[first, captionField(third), 0, 5, 11]]);
  expect(search([both], { text: 'holz' })).toEqual([
    [first, captionField(second), 0, 0, 4],
    [first, captionField(third), 0, 0, 4],
  ]);
});

it('SVE-01 AK1: with a text its kind does not show should not find it', () => {
  const card = written(objectOf('card', first), richText('Kasse'), 'description');
  const converted = convertObject(card, 'note', alice);

  expect(search(converted === null ? [] : [converted], { text: 'kasse' })).toEqual([]);
});

it('SVE-01 AK4: with kinds and colours but no text should return whole objects', () => {
  const objects = [
    noteObject(first, { color: 'mint' }),
    noteObject(second, { color: 'sky' }),
    shapeObject(third, { fill: 'mint' }),
  ];

  expect(search(objects, { kinds: ['note'], colors: ['mint'] })).toEqual([first]);
  expect(search(objects, { colors: ['mint'] })).toEqual([first, third]);
});

it('SVE-01 AK4: with a filter and a text should only find text the filter lets through', () => {
  const objects = [note('Kasse'), written(shapeObject(second), richText('Kasse'))];

  expect(search(objects, { text: 'kasse', kinds: ['shape'] })).toEqual([[second, 'text', 0, 0, 5]]);
});

it('SVE-01 AK4: with labels should find objects with one of them, however it is written', () => {
  const [label, other] = [`labels/${testId(0x91)}`, `labels/${testId(0x92)}`];
  const objects = [
    withProps(noteObject(first), { [label]: 'Küche', [other]: 'Offen' }),
    withProps(objectOf('card', second), { [label]: 'KÜCHE' }),
    withProps(noteObject(third), { [label]: 'Garten' }),
  ];

  expect(search(objects, { labels: ['küche', 'Terrasse'] })).toEqual([first, second]);
});

it('SVE-01 AK4: with several filters should only find what passes all of them', () => {
  const label = { [`labels/${testId(0x91)}`]: 'Küche' };
  const objects = [
    noteObject(first, { color: 'mint' }),
    withProps(noteObject(second, { color: 'mint' }), label),
    withProps(noteObject(third, { color: 'sky' }), label),
  ];

  expect(search(objects, { colors: ['mint'], labels: ['Küche'] })).toEqual([second]);
});

it('SVE-01 AK4: with a board should offer each kind, colour and label on it once', () => {
  const label = `labels/${testId(0x91)}`;
  const objects = [
    withProps(noteObject(first, { color: 'mint' }), { [label]: 'Küche' }),
    withProps(noteObject(second, { color: 'mint' }), { [label]: 'küche' }),
    noteObject(third, { color: 'sky' }),
    objectOf('image', testId(4)),
  ];

  expect(filterChoices(objects)).toEqual({
    kinds: ['note', 'image'],
    colors: ['mint', 'sky'],
    labels: ['Küche'],
  });
});

it('with neither text nor filter should find nothing', () => {
  expect(search([note('Kasse')], { text: '  ' })).toEqual([]);
});

it.each([
  ['a note', noteObject(first, { color: 'sky' }), 'sky'],
  ['a filled shape', shapeObject(first, { fill: 'mint', stroke: 'brick' }), 'mint'],
  ['an empty shape', shapeObject(first, { fill: 'none', stroke: 'brick' }), 'brick'],
  ['an invisible shape', shapeObject(first, { fill: 'none', stroke: 'none' }), null],
  ['a connector', objectOf('connector', first, { color: 'green' }), 'green'],
  ['an empty frame', objectOf('frame', first), null],
  ['a sticker', objectOf('sticker', first), null],
])('SVE-01 AK4: with %s should name the colour people see', (_, object, color) => {
  expect(colorOf(object)).toBe(color);
});

it('SVE-01 AK1: with any word taken from a text should find it where it was taken', async () => {
  const letter = fc.constantFrom('a', 'Ä', 'ß', 'é', 'E\u0301', 'İ', '👍', ' ', 'ﬁ', 'Σ');
  await fc.assert(
    fc.property(
      fc.array(letter, { minLength: 1, maxLength: 12 }),
      fc.nat(11),
      fc.integer({ min: 1, max: 5 }),
      (letters, from, count) => {
        const at = from % letters.length;
        const word = letters.slice(at, at + count).join('');
        const start = letters.slice(0, at).join('').length;

        const hits = searchObjects([note(letters.join(''))], { text: word, ...everything });

        if (word.trim() === '') return;
        const lead = word.length - word.trimStart().length;
        const end = start + word.trimEnd().length;
        // Equal letters ahead can be part of an earlier hit that overlaps this one.
        expect(
          hits.some(({ place }) => place !== null && place.start < end && place.end > start + lead),
        ).toBe(true);
      },
    ),
    { seed: 20_261_223, numRuns: 1_000 },
  );
});

it.each([
  ['Straße', 's', ['S', 'ß']],
  ['Straße', 'as', ['aß']],
  ['Straße', 'SS', ['ß']],
  ['Überall über', ' über ', ['Über', 'über']],
  ['Kasse', 'tent', []],
  ['Kasse', ' ', []],
])(
  'SVE-02: with "%s" and the search for "%s" should mark each place once',
  (text, wanted, expected) => {
    const marked = matchesOf(text, wanted).map(({ start, end }) => text.slice(start, end));

    expect(marked).toEqual(expected);
  },
);

it('SVE-01: with a sign that stands for two letters should find it once on a board', () => {
  const objects = [written(noteObject(first), richText('Straße'))];

  const hits = searchObjects(objects, { ...everything, text: 's' });

  expect(hits.map(({ place }) => [place?.start, place?.end])).toEqual([
    [0, 1],
    [4, 5],
  ]);
});

it('SVE-02 AK1: with paragraphs, a label and no text in a field should list what people read', () => {
  const card = withProps(written(objectOf('card', first), richText('Rent a tent', '', 'Soon')), {
    'labels/a': 'Camping',
    'labels/b': null,
  });

  expect(writtenIn(card)).toEqual(['Rent a tent', 'Soon', 'Camping']);
});

it.each([
  ['a short text', 'Rent a tent', 'TENT', 'Rent a tent'],
  ['a match at the start', 'tent and much more besides', 'tent', 'tent and much…'],
  ['a match at the end', 'before there was a tent', 'tent', '…re was a tent'],
  ['a match in the middle', 'something a tent something', 'tent', '…g a tent some…'],
  ['an emoji at the cut', '👩👩👩👩👩👩👩 tent', 'tent', '…👩👩👩👩 tent'],
])('SVE-02: with %s should show the part around the match', (_case, text, wanted, expected) => {
  expect(excerptAround(text, wanted, 13)).toBe(expected);
});

it('SVE-02: with a text without the match should have nothing to show', () => {
  expect(excerptAround('Kasse', 'tent', 13)).toBeNull();
});
