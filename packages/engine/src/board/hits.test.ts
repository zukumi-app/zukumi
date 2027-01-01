import type { Id, SearchHit } from '@zukumi/model';
import { fullSize } from '@zukumi/model/service';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import { plainParagraph } from '../text/index.ts';
import { Hits, viewOfHit } from './hits.ts';

const scene = new Scene(() => undefined);
scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
scene.load(
  new TestDocument(
    testObject('text', 'text', { x: 1000, sizing: 'fixed', width: 400 }, 'Holz und Leim und Lack'),
    testObject('turned', 'shape', { width: 200, height: 100, rotation: 90 }, 'Holz'),
    testObject('full', 'note', { x: 2000 }, `${'Holz '.repeat(400)}Leim`),
    testObject('unseen', 'text', { x: 3000, sizing: 'fixed', width: 400 }, 'Leim'),
    testObject(
      'read',
      'text',
      { x: 7000, sizing: 'fixed', width: 400, fontSize: 20, readAs: 'markdown' },
      '**Holz**',
    ),
    testObject('stack', 'stack', { x: 4000 }),
    testObject('top', 'note', { parent: 'stack', rank: 'V00001' }, 'Lack'),
    testObject('below', 'note', { parent: 'stack', rank: 'V00002' }, 'Holz'),
    testObject('topic', 'mindmap_node', { x: 5000, collapsed: true }, 'Werkstatt'),
    testObject('subtopic', 'mindmap_node', { branch: 'topic' }, 'Holz'),
    testObject(
      'line',
      'connector',
      {
        route: 'straight',
        textDirection: 'along',
        start: { object: null, anchor: null, x: 6000, y: 0 },
        end: { object: null, anchor: null, x: 6000, y: 400 },
      },
      'Leim',
    ),
  ),
);
scene.setCaptionTools({
  language: 'en',
  personName: () => null,
  readingOf: () => {
    const { runs, ...paragraph } = plainParagraph('Holz');
    const words = { ...paragraph, runs: runs.map((run) => ({ ...run, written: 2 })) };
    return { parts: [{ type: 'words', level: 0, paragraphs: [words] }] };
  },
});
for (const id of ['text', 'turned', 'full', 'line', 'read']) scene.layOut(entry(id));

function entry(id: Id): SceneObject {
  const found = scene.get(id);
  if (found === undefined) throw new Error('There is no such object.');
  return found;
}

function hit(object: Id, start: number, end: number): SearchHit {
  return { object, place: { field: 'text', paragraph: 0, start, end } };
}

function marksFor(hits: readonly SearchHit[], current: number): ReturnType<Hits['marks']> {
  const shown = new Hits();
  shown.show(hits, current);
  return shown.marks(scene, (id) => scene.get(id) ?? null);
}

it('SVE-01 AK2: with several places in a text should frame each, the current one last and stronger', () => {
  const marks = marksFor([hit('text', 5, 8), hit('text', 14, 17)], 0);

  expect(marks).toMatchObject([
    { type: 'frame', width: 1, rect: { y: 0 } },
    { type: 'frame', width: 3, rect: { y: 0 } },
  ]);
  const [other, current] = marks.map((mark) => (mark.type === 'frame' ? mark.rect : null));
  expect(other?.x).toBeGreaterThan((current?.x ?? 0) + (current?.width ?? 0));
  expect(current?.x).toBeGreaterThan(1000);
});

it('SVE-01 AK2: with a word whose signs nobody sees should frame the word', () => {
  const [mark] = marksFor([hit('read', 2, 6)], 0);

  // The sheet has an edge of 20, and every letter is 10 wide.
  expect(mark).toMatchObject({ type: 'frame', rect: { x: 7020, width: 40 }, turn: 0 });
});

it('SVE-01 AK2: with a turned object should turn the frame with it', () => {
  const [mark] = marksFor([hit('turned', 0, 4)], 0);

  expect(mark).toMatchObject({ turn: Math.PI / 2 });
  const { rect } = entry('turned');
  if (mark?.type !== 'frame') throw new Error('Hits have frames.');
  // The text stands in the middle, and so does its frame.
  expect(mark.rect.x + mark.rect.width / 2).toBeCloseTo(rect.x + rect.width / 2);
  expect(mark.rect.y + mark.rect.height / 2).toBeCloseTo(rect.y + rect.height / 2);
});

it('SVE-01 AK2, OBJ-04 AK22: with a text along a connector should turn the frame with it', () => {
  const [mark] = marksFor([hit('line', 0, 4)], 0);

  if (mark?.type !== 'frame') throw new Error('Hits have frames.');
  expect(mark.turn).toBeCloseTo(-Math.PI / 2);
  // The text stands in the middle of the line, and so does its frame, except for a rounded half.
  expect(Math.abs(mark.rect.x + mark.rect.width / 2 - 6000)).toBeLessThan(1);
  expect(mark.rect.y + mark.rect.height / 2).toBeCloseTo(200, 0);
});

it.each([
  ['a filter alone', { object: 'full', place: null }],
  ['text that does not fit into its note', hit('full', 2000, 2004)],
  [
    'a property that is not drawn as text',
    { object: 'full', place: { field: 'alternative', paragraph: 0, start: 0, end: 2 } },
  ],
])('SVE-01 AK2: with %s should frame the object', (...[, found]) => {
  expect(marksFor([found], 0)).toMatchObject([{ rect: entry('full').rect }]);
});

it('SVE-01 AK2: with a text nobody has seen yet should frame the object for now', () => {
  expect(marksFor([hit('unseen', 0, 4)], -1)).toMatchObject([{ rect: entry('unseen').rect }]);
});

it.each([
  ['below the top note of a closed stack', 'below', 'stack'],
  ['under a collapsed topic', 'subtopic', 'topic'],
])('SVE-01 AK2: with a hit %s should frame what hides it', (...[, hidden, holder]) => {
  const { rect } = entry(holder);

  expect(marksFor([hit(hidden, 0, 4)], 0)).toMatchObject([{ rect }]);
  expect(viewOfHit(hit(hidden, 0, 4), entry(holder), scene, 1).rect).toEqual(rect);
});

it('with a hit whose object is gone should frame nothing', () => {
  expect(marksFor([hit('gone', 0, 4)], 0)).toEqual([]);
});

describe('view of a hit', () => {
  it('SVE-01 AK2: with a legible text should only name its place', () => {
    const { rect, fit } = viewOfHit(hit('text', 5, 8), entry('text'), scene, 1);

    expect(fit).toBeNull();
    expect(rect.width).toBeLessThan(100);
  });

  it('SVE-01 AK2: with a text too small to read should come closer', () => {
    const { rect, fit } = viewOfHit(hit('text', 5, 8), entry('text'), scene, 0.1);

    expect(rect.height * (fit?.maxZoom ?? 0)).toBeCloseTo(20);
  });

  it('SVE-01 AK2: with an object too small to see should come closer', () => {
    const found = { object: 'full', place: null };

    expect(viewOfHit(found, entry('full'), scene, 0.05).fit).toMatchObject({
      maxZoom: fullSize,
    });
    expect(viewOfHit(found, entry('full'), scene, 0.5).fit).toBeNull();
  });
});
