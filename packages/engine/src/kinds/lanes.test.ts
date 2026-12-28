import { emptyTextField, type BoardObject, type LanesProps, type TextField } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import type { DrawItem } from './draw-item.ts';

/** As the server gives them. Others do not count as entries. */
const ids = {
  one: '00000000-0000-4000-8000-000000000001',
  two: '00000000-0000-4000-8000-000000000002',
  three: '00000000-0000-4000-8000-000000000003',
};

type Texts = Readonly<Record<string, string>>;

/** Three lanes of 200, 120 and 200. */
function lanes(props: Partial<LanesProps> = {}, texts: Texts = {}): BoardObject {
  const object = testObject('l', 'lanes', {
    length: 800,
    [`lanes/${ids.one}`]: { rank: 'V00001', size: 200 },
    [`lanes/${ids.two}`]: { rank: 'V00002', size: 120 },
    [`lanes/${ids.three}`]: { rank: 'V00003', size: 200 },
    ...props,
  });
  const fields = Object.entries(texts).map(([field, text]): [string, TextField] => [
    field,
    { ...emptyTextField('l'), content: richText(text) },
  ]);
  return { ...object, texts: { ...object.texts, ...Object.fromEntries(fields) } };
}

function sceneOf(...objects: BoardObject[]) {
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(new TestDocument(...objects));
  const entry = scene.get('l');
  if (entry === undefined) throw new Error('The lanes are missing');
  scene.layOut(entry);
  return { scene, entry };
}

function textsOf(items: readonly DrawItem[]) {
  return items.flatMap((item) => (item.type === 'text' ? [item] : []));
}

describe('drawing', () => {
  it('OBJ-13 AK1: with named lanes should write each title at the beginning of its lane', () => {
    const { scene, entry } = sceneOf(
      lanes({}, { [`title/${ids.one}`]: 'Lager', [`title/${ids.two}`]: 'Kasse' }),
    );

    const [first, second, ...others] = textsOf(scene.groupOf(entry).items);

    expect([first?.text.paragraphs, second?.text.paragraphs]).toEqual([['Lager'], ['Kasse']]);
    expect([first?.x, second?.x]).toEqual([24, 24]);
    expect(second?.y).toBeGreaterThan(200);
    expect(others).toEqual([]);
  });

  it('OBJ-13: with columns should write the titles side by side', () => {
    const { scene, entry } = sceneOf(
      lanes(
        { direction: 'columns' },
        { [`title/${ids.one}`]: 'Lager', [`title/${ids.two}`]: 'Kasse' },
      ),
    );

    const [first, second] = textsOf(scene.groupOf(entry).items);

    expect([first?.x, second?.x]).toEqual([24, 224]);
    expect(first?.y).toBe(second?.y);
    expect(entry.box).toMatchObject({ width: 520, height: 800 });
  });

  it('OBJ-13: with a title for all should place it above and count it as part of the drawing', () => {
    const { scene, entry } = sceneOf(lanes({}, { text: 'Ablauf' }));

    const [title] = textsOf(scene.groupOf(entry).items);

    expect(title).toMatchObject({ x: 0, y: entry.extent.y });
    expect(entry.extent.y).toBeLessThan(0);
  });

  it('OBJ-13: with a title too long for its lane should cut it with three dots', () => {
    const { scene, entry } = sceneOf(
      lanes({}, { [`title/${ids.two}`]: 'Kasse und Lager '.repeat(12) }),
    );

    const [title, dots] = textsOf(scene.groupOf(entry).items);

    const { lines = [], lineHeight = 0 } = title?.text.layout ?? {};
    expect(lines.length * lineHeight).toBeLessThanOrEqual(104);
    expect(dots?.text.paragraphs).toEqual(['…']);
  });

  it('OBJ-13: with the whole text asked for should show every line of a long title', () => {
    const { scene, entry } = sceneOf(
      lanes({}, { [`title/${ids.two}`]: 'Kasse und Lager '.repeat(12) }),
    );

    const { items } = scene.expandedGroupOf(entry);

    const [title, ...others] = textsOf(items);
    expect(title?.text.layout.lines.length).toBeGreaterThan(8);
    expect(others).toEqual([]);
  });
});

describe('hits', () => {
  const at = (x: number, y: number) => {
    const { scene } = sceneOf(lanes({}, { text: 'Ablauf' }));
    return scene.objectAt({ x, y }, 6)?.object.id ?? null;
  };

  it('OBJ-13: with a point in a lane should leave it to what lies there', () => {
    expect(at(500, 100)).toBeNull();
  });

  it('OBJ-13: with a point on a title, a line or the edge should catch the lanes', () => {
    expect([at(60, 100), at(500, 203), at(803, 100), at(20, -15)]).toEqual(['l', 'l', 'l', 'l']);
  });

  it('OBJ-13 AK1: with a point on a title should mean this title', () => {
    const { scene, entry } = sceneOf(lanes({}, { text: 'Ablauf' }));

    const fields = [
      { x: 60, y: 100 },
      { x: 60, y: 250 },
      { x: 20, y: -15 },
    ].map((point) => scene.fieldAt(entry, point));

    expect(fields).toEqual([`title/${ids.one}`, `title/${ids.two}`, 'text']);
  });

  it('OBJ-13: with no lanes left should still be there to be found', () => {
    const none = {
      [`lanes/${ids.one}`]: null,
      [`lanes/${ids.two}`]: null,
      [`lanes/${ids.three}`]: null,
    };
    const { scene } = sceneOf(lanes(none));

    expect(scene.objectAt({ x: 300, y: 2 }, 6)?.object.id).toBe('l');
  });
});

it('ZFL-03 AK2: with the board far away should draw the title above the lanes larger', () => {
  const { scene, entry } = sceneOf(lanes({}, { text: 'Ablauf' }));
  const before = entry.extent.y;

  scene.setZoom(0.1);

  expect(scene.get('l')?.extent.y).toBeLessThan(before * 4);
});

it('OBJ-13 AK2: with a connector between two lanes should run through them', () => {
  const end = (object: string) => ({ object, anchor: null, x: 0, y: 0 });
  const objects = [
    lanes(),
    testObject('a', 'note', { x: 220, y: 0, scale: 0.5, parent: 'l' }),
    testObject('b', 'note', { x: 220, y: 330, scale: 0.5, parent: 'l' }),
    testObject('c', 'connector', { route: 'elbow', start: end('a'), end: end('b') }),
  ];

  const { scene } = sceneOf(...objects);
  scene.route(Infinity);

  const rect = scene.get('c')?.rect;
  expect(rect).toMatchObject({ width: 0, y: 100, height: 230 });
});
