import {
  cellField,
  emptyTextField,
  tableOf,
  type BoardObject,
  type CardProps,
  type Id,
  type TextField,
} from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import type { DrawItem } from './draw-item.ts';
import { hostOf } from './link-card.ts';

function sceneOf(object: BoardObject, personName: string | null = null): Scene {
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.setCaptionTools({ language: 'de', personName: () => personName });
  scene.load(new TestDocument(object));
  return scene;
}

function entryOf(scene: Scene) {
  const entry = scene.get('a');
  if (entry === undefined) throw new Error('The object is missing');
  scene.layOut(entry);
  return entry;
}

function itemsOf(object: BoardObject, personName?: string): readonly DrawItem[] {
  const scene = sceneOf(object, personName);
  return scene.groupOf(entryOf(scene)).items;
}

function wordsIn(items: readonly DrawItem[]): string[] {
  return items.flatMap((item) => (item.type === 'text' ? item.text.paragraphs : []));
}

function withTexts(object: BoardObject, texts: Readonly<Record<string, string>>): BoardObject {
  const fields = Object.entries(texts).map(([field, text]): [string, TextField] => [
    field,
    { ...emptyTextField(object.id), content: richText(text) },
  ]);
  return { ...object, texts: { ...object.texts, ...Object.fromEntries(fields) } };
}

const idOf = (at: number): Id => `00000000-0000-4000-8000-00000000000${String(at)}`;

/** Rows 1 and 2, columns 3 and 4. */
function table(texts: Readonly<Record<string, string>> = {}): BoardObject {
  let last = 0;
  const newId = (): Id => {
    last += 1;
    return idOf(last);
  };
  return withTexts(testObject('a', 'table', tableOf(2, 2, newId)), texts);
}

describe('texts that follow from properties', () => {
  /** The words of an object after its properties have changed. */
  function wordsAfter(before: BoardObject, after: BoardObject): string[] {
    const document = new TestDocument(before);
    const scene = new Scene((error) => {
      throw error;
    });
    scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
    scene.setCaptionTools({ language: 'de', personName: () => 'Person A' });
    scene.load(document);
    scene.groupOf(entryOf(scene));
    document.put(after);
    scene.refresh(['a']);
    return wordsIn(scene.groupOf(entryOf(scene)).items);
  }

  it('OBJ-09: with the day and the person taken off a card should show neither any more', () => {
    const planned = testObject('a', 'card', { due: '2026-12-24', assignee: 'p1' }, 'Leim kaufen');
    const plain = testObject('a', 'card', {}, 'Leim kaufen');

    expect(wordsAfter(planned, plain)).toEqual(['Leim kaufen']);
  });

  it('NOT-08 AK3: with the last label taken off a note should show it no longer', () => {
    const labelled = testObject('a', 'note', { 'labels/one': 'Garten' }, 'Leim');
    const plain = testObject('a', 'note', { 'labels/one': null }, 'Leim');

    expect(wordsAfter(labelled, plain)).toEqual(['Leim']);
  });
});

it('OBJ-08 AK1: with a text that needs more lines should make its whole row higher', () => {
  const long = table({ [cellField(idOf(1), idOf(3))]: 'Holz und Leim und Schrauben und Farbe' });

  const [before, after] = [table(), long].map((object) => entryOf(sceneOf(object)).box);

  expect(before).toMatchObject({ width: 440, height: 128 });
  expect(after?.width).toBe(440);
  expect(after?.height).toBeGreaterThan(128);
});

it('OBJ-08: with a higher first row should move the texts of the second one down', () => {
  const [first, second] = [cellField(idOf(1), idOf(3)), cellField(idOf(2), idOf(4))];
  const long = 'Holz und Leim und Schrauben und Farbe';

  const [calm, moved] = [{ [second]: 'Leim' }, { [first]: long, [second]: 'Leim' }].map((texts) =>
    itemsOf(table(texts)).findLast((item) => item.type === 'text'),
  );

  expect(calm).toMatchObject({ x: 236, y: 79 });
  expect(moved?.type === 'text' && moved.y).toBeGreaterThan(79);
});

it.each([
  ['top', 76],
  ['middle', 79],
  ['bottom', 82],
] as const)('OBJ-08: with texts at the %s should draw and edit them there', (verticalAlign, y) => {
  const field = cellField(idOf(2), idOf(4));
  const props = { ...table().props, verticalAlign, align: 'end' } as const;
  const object = withTexts(testObject('a', 'table', props), { [field]: 'Leim' });
  const scene = sceneOf(object);
  const entry = entryOf(scene);

  const drawn = scene.groupOf(entry).items.findLast((item) => item.type === 'text');

  expect(drawn).toMatchObject({ x: 236, y });
  expect(scene.texts.placeText(object, field, richText('Leim'))?.place).toMatchObject({
    x: 236,
    y,
  });
});

it('OBJ-08 AK2: with a point in a cell should mean its text', () => {
  const scene = sceneOf(table());
  const entry = entryOf(scene);

  const fields = [
    { x: 10, y: 10 },
    { x: 220, y: 70 },
    { x: 900, y: 10 },
  ].map((point) => scene.fieldAt(entry, point));

  expect(fields).toEqual([cellField(idOf(1), idOf(3)), cellField(idOf(2), idOf(4)), null]);
});

it('OBJ-08: with one text changed should not lay out the others again', () => {
  const texts = {
    [cellField(idOf(1), idOf(3))]: 'Holz',
    [cellField(idOf(2), idOf(4))]: 'Leim',
  };
  const measured: string[] = [];
  const document = new TestDocument(table(texts));
  const scene = new Scene(() => undefined);
  const advance = (text: string, fontSize: number): number => {
    measured.push(text);
    return testMeasure.advance(text, fontSize, 'regular');
  };
  scene.setTextTools({
    measure: { ...testMeasure, advance, width: advance },
    splitWord: () => [],
  });
  scene.load(document);
  measured.length = 0;

  document.put(table({ ...texts, [cellField(idOf(2), idOf(4))]: 'Farbe' }));
  scene.refresh(['a']);

  expect(measured.length).toBeGreaterThan(0);
  expect(measured.join(' ')).not.toContain('Holz');
});

it('OBJ-08: with no rows left should still be there to be found', () => {
  const empty = testObject('a', 'table');

  expect(entryOf(sceneOf(empty)).box.height).toBeGreaterThan(0);
});

const card = (props: Partial<CardProps> = {}, texts = {}): BoardObject =>
  withTexts(testObject('a', 'card', props, 'Regal bauen'), texts);

it('OBJ-09: with everything filled in should show all of it', () => {
  const full = card(
    { due: '2026-12-24', assignee: 'someone', done: true, 'labels/id-1': 'Werkstatt' },
    { description: 'Bretter liegen im Keller' },
  );

  const words = wordsIn(itemsOf(full, 'Person A'));

  expect(words).toEqual(
    expect.arrayContaining(['Werkstatt', 'Regal bauen', 'Bretter liegen im Keller', '24.12.2026']),
  );
  expect(itemsOf(full, 'Person A').length).toBeGreaterThan(itemsOf(full).length + 1);
});

it('OBJ-09: with only a title should have its usual height', () => {
  expect(entryOf(sceneOf(card())).box).toMatchObject({ width: 328, height: 110 });
});

it('OBJ-09: with a long description should grow with it', () => {
  const long = card({}, { description: 'Bretter liegen im Keller. '.repeat(20) });

  expect(entryOf(sceneOf(long)).box.height).toBeGreaterThan(300);
});

it('OBJ-09: with many labels should begin a new line for them', () => {
  const labels: Record<`labels/${string}`, string> = Object.fromEntries(
    ['Werkstatt', 'Einkauf', 'Garten', 'Dringend'].map((label) => [`labels/${label}`, label]),
  );

  const places = itemsOf(card(labels)).flatMap((item) =>
    item.type === 'text' && item.text.paragraphs[0] !== 'Regal bauen' ? [item] : [],
  );

  expect(new Set(places.map(({ y }) => y)).size).toBeGreaterThan(1);
  expect(Math.max(...places.map(({ x, text }) => x + text.layout.width))).toBeLessThan(328);
});

it('OBJ-09: with a point on the description should mean the description', () => {
  const scene = sceneOf(card({}, { description: 'Bretter liegen im Keller' }));
  const entry = entryOf(scene);

  const fields = [25, 60].map((y) => scene.fieldAt(entry, { x: 20, y }));

  expect(fields).toEqual(['text', 'description']);
});

it('OBJ-09: with an empty description being written should make room for it', () => {
  const scene = sceneOf(card({ due: '2026-12-24' }));
  const before = entryOf(scene).box.height;

  scene.setWriting({
    object: 'a',
    field: 'description',
    content: richText('eins\nzwei\ndrei\nvier'),
  });

  expect(entryOf(scene).box.height).toBeGreaterThan(before);
});

describe('link card', () => {
  const link = (props: { url: string; title?: string }): BoardObject =>
    testObject('a', 'link_card', props);

  it('OBJ-12 AK2: with a title should show it above the host', () => {
    const items = itemsOf(link({ url: 'https://www.example.com/a/b', title: 'Bauplan' }));

    expect(wordsIn(items)).toEqual(['Bauplan', 'example.com']);
  });

  it('OBJ-12 AK2: without a title should show the host in its place', () => {
    expect(wordsIn(itemsOf(link({ url: 'https://example.com/' })))[0]).toBe('example.com');
  });

  it('OBJ-12 AK2: with an address for mail should name the recipient', () => {
    const { props } = testObject('a', 'link_card', { url: 'mailto:team@example.com' });

    expect(hostOf(props)).toBe('team@example.com');
  });

  it('OBJ-12 AK2: with an address no browser understands should show it as it is', () => {
    const { props } = testObject('a', 'link_card', { url: 'https://a:99999' });

    expect(hostOf(props)).toBe('https://a:99999');
  });

  it('OBJ-12: with a very long title should not leave the card', () => {
    const object = link({ url: 'https://example.com', title: 'Bauplan '.repeat(24) });

    const items = itemsOf(object);

    const [title, dots] = items.filter((item) => item.type === 'text');
    if (title === undefined || dots === undefined) throw new Error('The title has no dots');
    const { lines } = title.text.layout;
    expect(lines).toHaveLength(2);
    expect(dots.text.paragraphs).toEqual(['…']);
    // Right behind the last word, in the same line and still on the card.
    expect(dots.x).toBe(title.x + (lines.at(-1)?.width ?? 0));
    expect(dots.y - title.y).toBe(title.text.layout.lineHeight);
    const end = dots.x + dots.text.boxWidth;
    expect(end).toBeLessThanOrEqual(entryOf(sceneOf(object)).box.width);
  });

  it('OBJ-12: with a title that just fits should show no dots', () => {
    const items = itemsOf(link({ url: 'https://example.com', title: 'Bauplan Bauplan' }));

    expect(wordsIn(items)).not.toContain('…');
  });

  it('OBJ-12: with the whole title asked for should grow until it fits', () => {
    const scene = sceneOf(link({ url: 'https://example.com', title: 'Bauplan '.repeat(24) }));

    const { items } = scene.expandedGroupOf(entryOf(scene));

    const title = items.find((item) => item.type === 'text');
    expect(title?.type === 'text' && title.text.layout.lines.length).toBeGreaterThan(4);
  });
});

it('OBJ-08: with a large letter in a narrow column should keep it within its cell', () => {
  const props = { ...table().props, fontSize: 60, density: 'compact' } as const;
  const narrow = { rank: 'V00000', width: 48 };
  const field = cellField(idOf(1), idOf(3));
  const object = withTexts(testObject('a', 'table', { ...props, [`columns/${idOf(3)}`]: narrow }), {
    [field]: '🎉',
  });

  const letter = itemsOf(object).find((item) => item.type === 'text');

  expect(letter?.x).toBe(8);
  expect(letter?.text.layout.width).toBeGreaterThan(0);
  expect(letter?.text.layout.width).toBeLessThanOrEqual(32);
});
