import { cellField, type BoardObject } from '@zukumi/model';
import { describe, expect, it, vi } from 'vitest';
import { ids, table } from '../board/test-support/tables.ts';
import { looseObject, richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Scene } from './scene.ts';
import type { SceneObject } from './scene-object.ts';

function sceneOf(document: TestDocument): Scene {
  const scene = new Scene(() => undefined);
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(document);
  return scene;
}

function entryIn(scene: Scene, id: string): SceneObject {
  const entry = scene.get(id);
  if (entry === undefined) throw new Error('There is no such object.');
  return entry;
}

const longText = 'Lend ladders at the weekend. '.repeat(60);

describe('texts of a scene', () => {
  it('with the font not there yet should lay out nothing and place no text', () => {
    const scene = new Scene(() => undefined);
    const note = testObject('a', 'note', {}, 'Hallo');
    scene.load(new TestDocument(note));

    expect(scene.layOut(entryIn(scene, 'a'))).toBe(false);
    expect(scene.placeText(note, 'text', richText('Hallo'))).toBeNull();
  });

  it('with a text laid out once should not do it again', () => {
    const scene = sceneOf(new TestDocument(testObject('a', 'note', {}, 'Hallo')));
    const entry = entryIn(scene, 'a');

    expect([scene.layOut(entry), scene.layOut(entry)]).toEqual([true, false]);
  });

  it.each([
    ['a wide note made square', 'note', { format: 'wide' }, { format: 'normal' }],
    ['a square note made wide', 'note', { format: 'normal' }, { format: 'wide' }],
    ['a narrower shape', 'shape', { width: 300 }, { width: 160 }],
    ['a narrower card', 'card', { width: 300 }, { width: 200 }],
    ['a narrower text', 'text', { sizing: 'fixed', width: 300 }, { sizing: 'fixed', width: 160 }],
  ] as const)('NOT-02 AK1: with %s should draw it as if new', (...[, kind, before, after]) => {
    const madeWith = (props: object): BoardObject =>
      looseObject('a', kind, props, 'Ladder is back, garden is open');
    const [old, resized] = [madeWith(before), madeWith(after)];
    const scene = sceneOf(new TestDocument(old));
    scene.layOut(entryIn(scene, 'a'));
    const first = scene.groupOf(entryIn(scene, 'a'));

    scene.override('a', resized);
    scene.layOut(entryIn(scene, 'a'));

    const shown = scene.groupOf(entryIn(scene, 'a'));
    expect(shown).toEqual(scene.drawingOf(resized));
    expect(shown).not.toEqual(first);
  });

  it.each([
    { name: 'a short text', text: 'Hallo', hides: false },
    { name: 'more text than fits', text: longText, hides: true },
  ])('NOT-04: with $name should say whether some is hidden: $hides', ({ text, hides }) => {
    const scene = sceneOf(new TestDocument(testObject('a', 'note', {}, text)));

    expect(scene.hidesText(entryIn(scene, 'a'))).toBe(hides);
  });

  it('NOT-04: with hidden text expanded should draw a taller note than usual', () => {
    const scene = sceneOf(new TestDocument(testObject('a', 'note', {}, longText)));
    const entry = entryIn(scene, 'a');
    scene.layOut(entry);

    const [usual, expanded] = [scene.groupOf(entry), scene.expandedGroupOf(entry)];

    expect(JSON.stringify(expanded)).not.toBe(JSON.stringify(usual));
    expect(scene.groupOf(entry)).toBe(usual);
  });
});

describe('titles of frames', () => {
  it('ZFL-03 AK2: with the view zoomed out should draw them larger, and other objects as before', () => {
    const scene = sceneOf(
      new TestDocument(testObject('f', 'frame', {}, 'Ideas'), testObject('a', 'note', { x: 900 })),
    );
    const before = [entryIn(scene, 'f'), entryIn(scene, 'a')].map(({ extent }) => extent);

    scene.setZoom(0.2);

    const after = [entryIn(scene, 'f'), entryIn(scene, 'a')].map(({ extent }) => extent);
    expect(after[0]?.height).toBeGreaterThan(before[0]?.height ?? Infinity);
    expect(after[1]).toEqual(before[1]);
  });

  it('ZFL-03 AK2: with a zoom that needs no larger titles should draw nothing anew', () => {
    const scene = sceneOf(new TestDocument(testObject('f', 'frame', {}, 'Ideas')));
    const before = scene.revision;

    scene.setZoom(1.2);

    expect(scene.revision).toBe(before);
  });
});

describe('shapes with more text than they have room for', () => {
  const text = 'One two three four five six seven eight nine ten eleven twelve thirteen';
  const small = { width: 100, height: 60 };

  it('OBJ-14 AK11: with text being written should grow, and return to its size without it', () => {
    const scene = sceneOf(new TestDocument(testObject('a', 'shape', small)));

    const heights = [text, 'One'].map((content) => {
      scene.setWriting({ object: 'a', field: 'text', content: richText(content) });
      return entryIn(scene, 'a').box.height;
    });

    expect(heights[0]).toBeGreaterThan(200);
    expect(heights[1]).toBe(60);
  });

  it('OBJ-14 AK11: with a connector at the lower side should keep it there', () => {
    const scene = sceneOf(
      new TestDocument(
        testObject('a', 'shape', small, text),
        testObject('c', 'connector', {
          route: 'straight',
          start: { object: 'a', anchor: { x: 0.5, y: 1 }, x: 0, y: 0 },
          end: { object: null, anchor: null, x: 50, y: 900 },
        }),
      ),
    );
    scene.route(Infinity);

    const [[, x, y] = []] = entryIn(scene, 'c').way;

    expect([x, y]).toEqual([50, entryIn(scene, 'a').box.height]);
  });

  it('OBJ-14 AK11: with all of its text visible should not say that some is hidden', () => {
    const scene = sceneOf(new TestDocument(testObject('a', 'shape', small, text)));

    expect(scene.hidesText(entryIn(scene, 'a'))).toBe(false);
  });

  it('ZFL-15 AK3: with one that cannot be measured should still load all others', () => {
    const broken = looseObject('a', 'shape', { variant: 'unknown' }, text);

    const scene = sceneOf(new TestDocument(broken, testObject('b', 'note')));

    expect(scene.get('b')).toBeDefined();
  });
});

describe('objects on their way', () => {
  const ends = {
    start: { object: 'a', anchor: null, x: 200, y: 100 },
    end: { object: 'b', anchor: null, x: 600, y: 100 },
  };
  const document = new TestDocument(
    testObject('a', 'note'),
    testObject('b', 'note', { x: 600 }),
    testObject('c', 'connector', { route: 'straight', ...ends }),
    testObject('free', 'connector', {
      start: { object: null, anchor: null, x: 0, y: 900 },
      end: { object: null, anchor: null, x: 100, y: 900 },
    }),
  );
  const idsOf = (entries: readonly SceneObject[]) => entries.map(({ object }) => object.id).sort();

  it('OBJ-04 AK2: with a connected object moved should find its connector', () => {
    expect(idsOf(sceneOf(document).connectorsAt(new Set(['a'])))).toEqual(['c']);
  });

  it('OBJ-04 AK2: with a connector among the moved objects should find it as well', () => {
    expect(idsOf(sceneOf(document).connectorsWith(new Set(['a', 'free'])))).toEqual(['c', 'free']);
  });

  it('OBJ-04 AK2: with a note should draw it as it is, because the whole layer moves', () => {
    const scene = sceneOf(document);
    const note = entryIn(scene, 'a');

    expect(scene.shiftedGroupsOf([note], () => ({ x: 50, y: 0 }))[0]).toBe(scene.groupOf(note));
  });

  it('with an object shown differently for a while should return to the saved one', () => {
    const scene = sceneOf(document);
    scene.override('a', testObject('a', 'note', { x: -500 }));
    const during = scene.get('a')?.rect.x;

    scene.override('a', null);

    expect([during, scene.get('a')?.rect.x]).toEqual([-500, 0]);
  });
});

it('OBJ-08: with the pointer over a full table should look at every cell only a few times', () => {
  const { r1, r2, r3, c1, c2, c3 } = ids;
  const cells = [r1, r2, r3].flatMap((row) => [c1, c2, c3].map((column) => cellField(row, column)));
  const texts = Object.fromEntries(cells.map((field) => [field, 'Hallo']));
  const scene = sceneOf(new TestDocument(table({}, texts)));
  const entry = entryIn(scene, 't');
  scene.layOut(entry);
  const read = vi.spyOn(entry.texts, 'get');

  scene.checkAt(entry, { x: 0, y: 0 }, 0);

  expect(read.mock.calls.length).toBeLessThanOrEqual(2 * cells.length);
});

it('OBJ-05 AK5: with an older frame title of several lines should draw all of it in one line', () => {
  const frames = ['Wood\nGlue', 'Wood Glue'].map((title) =>
    sceneOf(new TestDocument(testObject('a', 'frame', { width: 600 }, title))),
  );

  const [older, usual] = frames.map((scene) => {
    scene.layOut(entryIn(scene, 'a'));
    return scene.groupOf(entryIn(scene, 'a'));
  });

  expect(older).toEqual(usual);
});
