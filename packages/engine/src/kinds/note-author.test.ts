import type { BoardObject, Id } from '@zukumi/model';
import { fullSize } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import type { DrawItem } from './draw-item.ts';

/** Every letter is 8 units wide in the size of names. */
const LETTER = 8;

/** The drawing of a note, with names for the people who are known. */
function draw(
  note: BoardObject,
  names: Readonly<Record<Id, string>> = { p1: 'Person A' },
): readonly DrawItem[] {
  const scene = new Scene(() => undefined);
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.setCaptionTools({
    language: 'de',
    personName: () => null,
    noteAuthor: (_note, account) => names[account] ?? null,
  });
  scene.load(new TestDocument(note));
  const [entry] = scene.layers;
  if (entry === undefined) throw new Error('There is no note.');
  scene.layOut(entry);
  return scene.groupOf(entry).items;
}

function namesIn(items: readonly DrawItem[]) {
  return items.flatMap((item) => {
    if (item.type !== 'text' || item.isExtra !== true) return [];
    const [line] = item.text.layout.lines;
    const text = item.text.paragraphs.join('').slice(line?.start, line?.end);
    return [{ text, x: item.x, right: item.x + (line?.width ?? 0) * item.scale }];
  });
}

const by = (author: Id | null, props: object = {}, text = 'Kasse'): BoardObject =>
  testObject('n', 'note', { author, ...props }, text);
const long = Array.from({ length: 60 }, () => 'Reparaturcafé').join(' ');

it('NOT-07 AK1: with a board at 100 % should show the name in letters of at least 10 pixels', () => {
  const sizes = draw(by('p1')).flatMap((item) =>
    item.type === 'text' && item.isExtra === true ? [item.text.layout.fontSize * item.scale] : [],
  );

  expect(sizes).toHaveLength(1);
  expect(Math.min(...sizes) * fullSize).toBeGreaterThanOrEqual(10);
});

it('SVE-07 AK3: with a note from a file should name the import instead of a person', () => {
  const names = namesIn(draw(by(null, { imported: true }), { import: 'Import' }));

  expect(names.map(({ text }) => text)).toEqual(['Import']);
});

it('NOT-07 AK1: with a known author should show the name in the middle of the footer', () => {
  const [name, ...others] = namesIn(draw(by('p1')));

  const width = 'Person A'.length * LETTER;
  expect(name).toEqual({ text: 'Person A', x: 100 - width / 2, right: 100 + width / 2 });
  expect(others).toEqual([]);
});

it.each(['Umzug planen', 'Umzug planen und Kartons besorgen', long])(
  'NOT-07 AK1: with a text as large as the note allows should leave the footer to the name',
  (text) => {
    const items = draw(by('p1', {}, text));

    const bottom = items.flatMap((item) => {
      if (item.type !== 'text' || item.isExtra === true) return [];
      const { offsetTop, lines, lineHeight } = item.text.layout;
      return item.y + offsetTop + lines.length * lineHeight;
    });
    // The footer is 24 high.
    expect(Math.max(...bottom)).toBeLessThanOrEqual(176);
    expect(namesIn(items)).toMatchObject([{ text: 'Person A' }]);
  },
);

it.each([
  { name: 'no author', author: null },
  { name: 'an author nobody knows', author: 'p9' },
])('NOT-07 AK3: with $name should show nothing in its place', ({ author }) => {
  expect(namesIn(draw(by(author)))).toEqual([]);
});

it('NOT-07: with a name that is too long should end it with three dots', () => {
  const name = 'Maximiliane Musterfrau von und zu Beispielhausen';

  const parts = namesIn(draw(by('p1'), { p1: name }));

  expect(parts.map(({ text }) => text)).toEqual([expect.stringMatching(/^Maximiliane/), '…']);
  expect(Math.max(...parts.map(({ right }) => right))).toBeLessThanOrEqual(184);
});

it('NOT-07: with more text than fits should keep the name clear of the sign for it', () => {
  const items = draw(by('p1', { scale: 2 }, long));

  const signs = items.flatMap((item) => (item.type === 'path' ? [item.path[0]] : []));
  const leftmost = Math.min(...signs.map((command) => Number(command?.[1])));
  const [name] = namesIn(items);
  expect(signs).toHaveLength(3);
  expect(name?.x).toBe(32);
  // The outline of a dot begins at one of its sides.
  expect(name?.right).toBeLessThan(leftmost - 8);
});

it('NOT-07 AK1: with the name asked for later should show it without a change to the note', () => {
  const scene = new Scene(() => undefined);
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  let isPointedAt = false;
  scene.setCaptionTools({
    language: 'de',
    personName: () => null,
    noteAuthor: () => (isPointedAt ? 'Person A' : null),
  });
  scene.load(new TestDocument(by('p1')));
  const shown = () => {
    const [entry] = scene.layers;
    if (entry === undefined) throw new Error('There is no note.');
    scene.layOut(entry);
    return namesIn(scene.groupOf(entry).items).length;
  };
  const before = shown();
  isPointedAt = true;

  scene.refreshCaptions(['n']);

  expect([before, shown()]).toEqual([0, 1]);
});

it('NOT-07 AK1: with the pointer gone again should take the name away', () => {
  const scene = new Scene(() => undefined);
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  let isPointedAt = true;
  scene.setCaptionTools({
    language: 'de',
    personName: () => null,
    noteAuthor: () => (isPointedAt ? 'Person A' : null),
  });
  scene.load(new TestDocument(by('p1')));
  const shown = () => {
    const [entry] = scene.layers;
    if (entry === undefined) throw new Error('There is no note.');
    scene.layOut(entry);
    return namesIn(scene.groupOf(entry).items).length;
  };
  const before = shown();
  isPointedAt = false;

  scene.refreshCaptions(['n']);

  expect([before, shown()]).toEqual([1, 0]);
});
