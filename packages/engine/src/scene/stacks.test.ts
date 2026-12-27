import type { BoardObject, Id, StackProps } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Scene } from './scene.ts';

const note = (id: Id, rank: string | null, props: object = {}): BoardObject =>
  testObject(id, 'note', { parent: 's', rank, x: 5000, y: 5000, ...props });

function open(fan: StackProps['fan'], ...notes: BoardObject[]) {
  const document = new TestDocument(testObject('s', 'stack', { x: 100, y: 200, fan }), ...notes);
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(document);
  return { scene, document };
}

const three = [
  note('low', 'V00003', { color: 'mint' }),
  note('top', 'V00001', { scale: 2, rotation: 45, format: 'wide' }),
  note('middle', 'V00002', { color: 'sky' }),
];
const idsOf = ({ layers }: Scene) => layers.map(({ object }) => object.id);

describe('a closed stack', () => {
  it('NOT-10 AK1: with three notes should show the top one only, in the size of the stack', () => {
    const { scene } = open('closed', ...three);

    expect(idsOf(scene)).toEqual(['s', 'top']);
    expect(scene.get('top')?.rect).toEqual({ x: 100, y: 200, width: 200, height: 200 });
  });

  it('NOT-10 AK1: with three notes should say how many there are and show those below', () => {
    const { scene } = open('closed', ...three);
    const entry = scene.get('s');
    if (entry === undefined) throw new Error('There is no stack.');
    scene.layOut(entry);

    const { items } = scene.groupOf(entry);

    const texts = items.flatMap((item) => (item.type === 'text' ? item.text.paragraphs : []));
    const fills = items.flatMap((item) => (item.type === 'path' ? item.fill : []));
    expect(texts).toEqual(['3']);
    expect(fills).toEqual(['note-mint', 'note-sky', 'raised']);
  });

  it('NOT-10 AK1: with a point on the top note should hit the stack', () => {
    const { scene } = open('closed', ...three);

    expect(scene.objectAt({ x: 150, y: 250 }, 0)?.object.id).toBe('s');
    expect(scene.selectable.map(({ object }) => object.id)).toEqual(['s']);
  });

  it('NOT-10 AK2: with the top note put at the bottom should show the next one', () => {
    const { scene, document } = open('closed', ...three);

    document.put(note('top', 'V00009'));
    scene.refresh(['top']);

    expect(idsOf(scene)).toEqual(['s', 'middle']);
  });

  it('with a note taken out should leave it at its own place and size', () => {
    const { scene, document } = open('closed', ...three);

    document.put(testObject('top', 'note', { x: 900, y: 0, scale: 2 }));
    scene.refresh(['top']);

    expect(idsOf(scene).toSorted()).toEqual(['middle', 's', 'top']);
    expect(scene.get('top')?.rect).toEqual({ x: 900, y: 0, width: 400, height: 400 });
  });

  it('OBJ-04: with a connector to a note below the top should lead it to the stack', () => {
    const [start, end] = ['low', null].map((object) => ({ object, anchor: null, x: 0, y: 300 }));
    const line = testObject('line', 'connector', { route: 'straight', start, end } as object);

    const { scene } = open('closed', ...three, line);

    expect(scene.get('line')?.rect.width).toBe(100);
  });

  it('SVE-01 AK2: with a note below the top one looked for should lead to the stack', () => {
    const { scene } = open('closed', ...three);

    const found = ['low', 'top', 'gone'].map((id) => scene.shownFor(id)?.object.id);

    expect(found).toEqual(['s', 'top', undefined]);
  });

  it('with no notes left should still be there to be hit', () => {
    const { scene } = open('closed');

    expect(scene.objectAt({ x: 150, y: 250 }, 0)?.object.id).toBe('s');
  });
});

describe('an open stack', () => {
  it('NOT-10 AK2: with three notes should lay them side by side, the top one on the right', () => {
    const { scene } = open('open', ...three);

    expect(idsOf(scene)).toEqual(['s', 'low', 'middle', 'top']);
    expect(['low', 'middle', 'top'].map((id) => scene.get(id)?.rect.x)).toEqual([100, 200, 300]);
  });

  it('NOT-10 AK2: with very many notes should not get wider than with eleven', () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) =>
        note(`n${String(index)}`, `V${String(index).padStart(5, '0')}`),
      );
    const widthOf = (count: number) => open('open', ...many(count)).scene.get('s')?.rect.width;

    expect(widthOf(60)).toBe(widthOf(11));
    expect(widthOf(4)).toBeLessThan(widthOf(11) ?? 0);
  });

  it('NOT-10 AK2: with a point on a note should hit the note, and the stack around it', () => {
    const { scene } = open('open', ...three);

    const hits = [150, 250, 450, 508].map((x) => scene.objectAt({ x, y: 300 }, 0)?.object.id);

    expect(hits).toEqual(['low', 'middle', 'top', 's']);
  });
});

it('WRK-09 AK1: with several kinds at a point should find the topmost of those asked for', () => {
  const scene = new Scene(() => undefined);
  scene.load(
    new TestDocument(
      testObject('f', 'frame', { width: 900, height: 900 }),
      testObject('n', 'note', { x: 100, y: 100, order: 'V1' }),
      testObject('t', 'shape', { x: 100, y: 100, order: 'V2' }),
    ),
  );
  const around = (x: number, ...kinds: string[]) =>
    scene.objectAround({ x, y: 150 }, ({ kind }) => kinds.includes(kind))?.object.id;

  expect([around(150, 'note', 'frame'), around(700, 'note', 'frame'), around(-5, 'frame')]).toEqual(
    ['n', 'f', undefined],
  );
});
