import type * as model from '@zukumi/model';
import type { BoardObject } from '@zukumi/model';
import { fullSize } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import type { Figure } from './kind-view.ts';

const inCharge = vi.hoisted((): { people: string[] } => ({ people: [] }));
vi.mock('@zukumi/model', async (original) => ({
  ...(await original<typeof model>()),
  assigneesOf: () => inCharge.people,
}));

const label = '00000000-0000-4000-8000-000000000001';
const everybody = ['ada', 'ben', 'cleo', 'dora', 'emil'];
let isUnnamed: boolean;

beforeEach(() => {
  inCharge.people = everybody;
  isUnnamed = false;
});

const figureOf = (person: string): Figure => ({
  ...{ label: person, initials: person.slice(0, 1).toUpperCase(), picture: null },
  ...{ color: 'ocean', isHere: true },
});

function show(object: BoardObject, author: string | null = 'Aylin Torun') {
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.setCaptionTools({
    ...{ language: 'en', figureOf },
    personName: (person) => (isUnnamed ? null : person),
    noteAuthor: () => author,
  });
  scene.load(new TestDocument(object));
  const [entry] = scene.layers;
  if (entry === undefined) throw new Error('There is nothing on the board.');
  scene.layOut(entry);
  const words = scene.groupOf(entry).items.flatMap((item) => {
    if (item.type !== 'text' || item.isExtra !== true) return [];
    const [line] = item.text.layout.lines;
    const text = item.text.paragraphs.join('').slice(line?.start, line?.end);
    return [{ text, right: item.x + (line?.width ?? 0) * item.scale }];
  });
  return { words, circles: scene.assigneesOn(entry), group: scene.groupOf(entry) };
}

const kinds = ['note', 'card', 'shape'] as const;
const objectOf = (kind: (typeof kinds)[number]): BoardObject =>
  testObject('o', kind, kind === 'shape' ? { width: 200, height: 120 } : {});

it.each(kinds)('NOT-08 AK4: with three people on a %s should show each of them', (kind) => {
  inCharge.people = everybody.slice(0, 3);

  const { words, circles } = show(objectOf(kind));

  expect(words.map(({ text }) => text)).toEqual(['A', 'B', 'C']);
  expect(circles.map(({ people }) => people)).toEqual([['ada'], ['ben'], ['cleo']]);
});

it.each(kinds)('NOT-08 AK4: with more people on a %s should show two and a number', (kind) => {
  const { words, circles } = show(objectOf(kind));

  expect(words.map(({ text }) => text)).toEqual(['A', 'B', '+3']);
  expect(circles.at(-1)?.people).toEqual(['cleo', 'dora', 'emil']);
});

it.each(kinds)(
  'NOT-08 AK4: with several people on a %s should only overlap at their rings',
  (kind) => {
    const { circles } = show(objectOf(kind));

    const [first = 0, second = 0, third = 0] = circles.map(({ center }) => center.x);
    const { radius = 0 } = circles[0] ?? {};
    for (const apart of [second - first, third - second]) {
      expect(apart).toBeLessThan(2 * radius);
      expect(apart).toBeGreaterThan(1.5 * radius);
    }
  },
);

it.each(kinds)(
  'NOT-08 AK4: with a board at 100 % should show circles of at least 15 pixels on a %s',
  (kind) => {
    const { circles } = show(objectOf(kind));

    expect(Math.round(2 * (circles[0]?.radius ?? 0) * fullSize)).toBeGreaterThanOrEqual(15);
  },
);

it.each(kinds)(
  'NOT-08 AK4: with more people on a %s should put no circle around the number',
  (kind) => {
    inCharge.people = everybody.slice(0, 2);
    const two = show(objectOf(kind)).group.items.filter(({ type }) => type === 'path');
    inCharge.people = everybody;

    const more = show(objectOf(kind)).group.items.filter(({ type }) => type === 'path');

    expect(more).toHaveLength(two.length);
  },
);

it.each([
  ['an empty shape', { fill: 'none' }, 'ink'],
  ['a filled shape', { fill: 'straw' }, 'note-ink'],
  ['a shape with the circles below', { fill: 'straw', variant: 'ellipse' }, 'ink'],
] as const)(
  'OBJ-14 AK12: with the number at %s should write it for its ground',
  (_, props, color) => {
    const { group } = show(testObject('o', 'shape', { width: 200, height: 120, ...props }));

    const last = group.items.at(-1);
    expect(last).toMatchObject({ type: 'text', color });
  },
);

it('NOT-08 AK3, AK4: with a text that fills the note should keep the circles between it and the lower edge', () => {
  const long = Array.from({ length: 60 }, () => 'Kasse').join(' ');
  const { circles } = show(testObject('o', 'note', {}, long));

  const { center, radius } = circles[0] ?? { center: { x: 0, y: 0 }, radius: 0 };
  // The text ends at 176.
  expect(center.y - radius).toBeGreaterThanOrEqual(176);
  expect(center.y + radius).toBeLessThanOrEqual(200);
});

it('NOT-08 AK4: with an author beside several people should keep the name clear of them', () => {
  const { words, circles } = show(testObject('o', 'note', { author: 'aylin' }));

  const [name] = words;
  const [first] = circles;
  expect(name?.right).toBeLessThan((first?.center.x ?? 0) - (first?.radius ?? 0));
});

it.each(kinds)('WRK-04 AK13: with nobody to be named on a %s should not show a number', (kind) => {
  isUnnamed = true;

  const { words, circles } = show(objectOf(kind));

  expect(words.filter(({ text }) => text !== 'Aylin Torun')).toEqual([]);
  expect(circles).toEqual([]);
});

it.each([
  ['note', { [`labels/${label}`]: 'A label that is far too long for the foot of a note' }],
  ['card', { width: 120, due: '2027-01-08' }],
] as const)(
  'WRK-04 AK13: with nobody to be named on a %s should not tell by a gap how many there are',
  (kind, props) => {
    isUnnamed = true;
    const shownFor = (count: number): unknown => {
      inCharge.people = everybody.slice(0, count);
      return show(testObject('o', kind, props), null).group;
    };

    const [one, two, many] = [1, 2, 5].map(shownFor);

    expect(two).toEqual(one);
    expect(many).toEqual(one);
  },
);
