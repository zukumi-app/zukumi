import type { BoardObject } from '@zukumi/model';
import { expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { mixed, TestDocument, testMeasure, testObject } from '../test-support.ts';
import { roundedPath } from './paths.ts';

/** Eight wide for each letter, between 16 and 184 on a note. */
function show(labels: readonly string[], props: object = {}, author: string | null = null) {
  const own = Object.fromEntries(labels.map((label, index) => [`labels/${String(index)}`, label]));
  const note: BoardObject = testObject('n', 'note', { author: 'p1', ...own, ...props }, 'Kasse');
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.setCaptionTools({
    language: 'en',
    personName: () => author ?? 'Ben',
    figureOf: () => ({ label: '', initials: 'BB', picture: null, color: null, isHere: false }),
    noteAuthor: () => author,
  });
  scene.load(new TestDocument(note));
  const [entry] = scene.layers;
  if (entry === undefined) throw new Error('There is no note.');
  scene.layOut(entry);
  const { items } = scene.groupOf(entry);
  const words = items.flatMap((item) => {
    if (item.type !== 'text' || item.isExtra !== true) return [];
    const [line] = item.text.layout.lines;
    const text = item.text.paragraphs.join('').slice(line?.start, line?.end);
    return [{ text, left: item.x, right: item.x + (line?.width ?? 0) * item.scale }];
  });
  const outlines = items.filter((item) => item.type === 'path' && item.fill === null);
  const inks = items.flatMap((item) => {
    if (item.type === 'text' && item.isExtra === true) return [item.color];
    return item.type === 'path' && item.stroke !== null ? [item.stroke.color] : [];
  });
  return { words, texts: words.map(({ text }) => text), outlines, inks: new Set(inks) };
}

it('NOT-08 AK3: with an author and a label should outline only the label', () => {
  const { words, outlines } = show(['Food'], {}, 'Mira');

  // Both together are 80 wide and stand in the middle.
  expect(words).toEqual([
    { text: 'Mira', left: 60, right: 92 },
    { text: 'Food', left: 102, right: 134 },
  ]);
  const place = { x: 96, y: 176, width: 44 };
  const [outline] = outlines;
  const height = outline?.type === 'path' ? heightOf(outline.path) : 0;
  expect(outlines).toMatchObject([{ path: roundedPath({ ...place, height }, height / 2) }]);
  expect(place.y + height).toBeLessThanOrEqual(200);
});

function heightOf(path: readonly (readonly [string, ...number[]])[]): number {
  const ys = path.map((command) => Number(command.at(-1))).filter((y) => !Number.isNaN(y));
  return Math.max(...ys) - Math.min(...ys);
}

it('NOT-08 AK3: with more labels than fit should count the others', () => {
  expect(show(['Bread', 'Food', 'Garden', 'Music']).texts).toEqual(['Bread', 'Food', '+2']);
  expect(show(['Community', 'Gardening']).texts).toEqual(['Community', '+1']);
});

it('NOT-08 AK3: with a long label should shorten it in one line within the note', () => {
  const { words, texts, outlines } = show(['Neighbourhood repair café in the old town']);

  expect(texts).toEqual(['Neighbourhood', '…']);
  expect(outlines).toHaveLength(1);
  expect(words.at(-1)?.right).toBeLessThan(184);
});

it('NOT-08 AK3: with a long name as well should shorten both', () => {
  const { words, texts } = show(['Neighbourhood'], {}, 'Aylin Torun');

  expect(texts).toEqual(['Aylin', '…', expect.stringMatching(/^Neig/), '…']);
  expect(words.at(-1)?.right).toBeLessThan(184);
});

it.each([
  ['one label', ['Neighbourhood']],
  ['several labels', ['Neighbourhood', 'Garden', 'Music']],
])(
  'NOT-08 AK3, AK4: with %s beside somebody in charge should leave the room to the circle',
  (...[, labels]) => {
    const { words } = show(labels, { assignee: 'p2' }, 'Aylin Torun');

    const others = words.filter(({ text }) => text !== 'BB');
    expect(others.length).toBeGreaterThan(1);
    // The circle begins at 160.
    expect(Math.max(...others.map(({ right }) => right))).toBeLessThanOrEqual(156);
  },
);

it.each([
  ['mint', 'note-ink', 'note-meta'],
  [mixed('101010'), 'note-bright-ink', 'note-bright-meta'],
])('OBJ-01, NOT-08 AK3: on %s should write and outline readably', (color, ink, meta) => {
  const { inks } = show(['Bread', 'Food', 'Garden'], { color }, 'Mira');

  expect(inks).toEqual(new Set([ink, meta]));
});
