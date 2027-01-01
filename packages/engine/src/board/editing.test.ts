import type { BoardObject, Id, Operation } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import { type EditCommand, editOperations } from './editing.ts';
import { gridPlan } from './grid-plan.ts';

function edit(command: EditCommand, objects: readonly BoardObject[], selected: Id[]): Operation[] {
  const document = new TestDocument(...objects);
  const scene = new Scene(() => undefined);
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(document);
  return editOperations(command, new Set(selected), scene, document);
}

const shape = testObject('s', 'shape', { x: 10, y: 20, width: 180, height: 120 });
const note = testObject('n', 'note', { x: 500 });

describe('entering size, angle and place as numbers', () => {
  it('ZFL-06 AK3: with a width should keep the height of a shape', () => {
    const operations = edit({ type: 'resize', width: 300 }, [shape], ['s']);

    expect(operations).toEqual([{ op: 'set', object: 's', props: { width: 300 } }]);
  });

  it('ZFL-06 AK2, AK3: with a height for shape and note should keep the note proportional', () => {
    const operations = edit({ type: 'resize', height: 400 }, [shape, note], ['s', 'n']);

    expect(operations).toEqual([
      { op: 'set', object: 'n', props: { scale: 2 } },
      { op: 'set', object: 's', props: { height: 400 } },
    ]);
  });

  it('ZFL-06 AK3: with a size out of range should take the closest one', () => {
    const operations = edit({ type: 'resize', width: 0 }, [shape], ['s']);

    expect(operations).toEqual([{ op: 'set', object: 's', props: { width: 4 } }]);
  });

  it.each([
    { entered: 45, saved: 45 },
    { entered: -90, saved: 270 },
    { entered: 720.0004, saved: undefined },
  ])('ZFL-06 AK3: with an angle of $entered should save $saved', ({ entered, saved }) => {
    const operations = edit({ type: 'turn_to', rotation: entered }, [shape], ['s']);

    const expected =
      saved === undefined ? [] : [{ op: 'set', object: 's', props: { rotation: saved } }];
    expect(operations).toEqual(expected);
  });

  it('ZFL-05 AK4: with a place should move the selection as a whole', () => {
    const operations = edit({ type: 'move_to', x: 0, y: 100 }, [shape, note], ['s', 'n']);

    expect(operations).toEqual([
      { op: 'set', object: 'n', props: { x: 490, y: 100 } },
      { op: 'set', object: 's', props: { x: 0, y: 120 } },
    ]);
  });

  it.each<EditCommand>([
    { type: 'resize', width: 300 },
    { type: 'turn_to', rotation: 45 },
    { type: 'move_to', x: 0, y: 0 },
    { type: 'to_top' },
  ])('ZFL-09 AK1: with a locked object and $type should change nothing', (command) => {
    const locked = testObject('l', 'shape', { x: 10, y: 20, locked: true });

    const operations = edit(command, [locked, note], ['l']);

    expect(operations).toEqual([]);
  });
});

describe('arranging as a grid', () => {
  it('ZFL-08 AK5: with a plan should show the places that would be saved', () => {
    const document = new TestDocument(shape, note, testObject('o', 'note', { x: 900 }));
    const scene = new Scene(() => undefined);
    scene.load(document);

    const { objects, operations } = gridPlan(
      new Set(['s', 'n', 'o']),
      { columns: 1, gap: 20 },
      scene,
    );

    const places = objects.map(({ id, props }) => `${id} ${String(props.x)} ${String(props.y)}`);
    expect(places.sort()).toEqual(['n 10 140', 'o 10 360', 's 10 0']);
    expect(operations).toHaveLength(3);
  });
});

describe('arranging within groups', () => {
  const members = [0, 300, 700].map((x, index) =>
    testObject(`m${String(index)}`, 'note', { x, y: index * 50, groups: ['g'] }),
  );

  it('ZFL-08 AK1: with a whole group should move it as one object', () => {
    const operations = edit(
      { type: 'align', to: 'top' },
      [...members, testObject('t', 'note', { y: -80 })],
      ['m0', 'm1', 'm2', 't'],
    );

    const heights = operations.map((operation) => operation.op === 'set' && operation.props);
    expect(heights).toEqual([{ y: -80 }, { y: -30 }, { y: 20 }]);
  });

  it('ZFL-08 AK2: with single objects of an open group should move them on their own', () => {
    const operations = edit({ type: 'align', to: 'top' }, members, ['m0', 'm1']);

    expect(operations).toEqual([{ op: 'set', object: 'm1', props: { y: 0 } }]);
  });
});

describe('one font size for several notes', () => {
  const noteWith = (id: Id, words: string, props: object = {}): BoardObject =>
    testObject(id, 'note', props, words);
  const long = 'A much longer thought that needs several lines on its note';

  function limitsOf(objects: readonly BoardObject[]): Record<Id, unknown> {
    const ids = objects.map(({ id }) => id);
    return Object.fromEntries(
      edit({ type: 'even_font_sizes' }, objects, ids).map((operation) => [
        operation.object,
        operation.op === 'set'
          ? (operation.props as { fontSizeLimit?: number }).fontSizeLimit
          : null,
      ]),
    );
  }

  it('NOT-04 AK5: with a short and a long text should give both the size of the long one', () => {
    const limits = limitsOf([noteWith('a', 'Go'), noteWith('b', long)]);

    expect(limits['a']).toBe(limits['b']);
    expect(limits['a']).toBeLessThan(72);
  });

  it('NOT-04 AK5: with notes of different sizes should let the texts look the same', () => {
    const { a, b } = limitsOf([noteWith('a', 'Go', { scale: 2 }), noteWith('b', long)]);

    expect(Number(a) * 2).toBeCloseTo(Number(b), 2);
  });

  it('NOT-04 AK5: with sizes agreed on before should start from the texts again', () => {
    const before = limitsOf([noteWith('a', 'Go'), noteWith('b', long)]);

    const after = limitsOf([noteWith('a', 'Go', { fontSizeLimit: 12 }), noteWith('b', long)]);

    expect(after).toEqual(before);
  });

  it('NOT-04 AK5: with an empty note should give it the size without counting it', () => {
    expect(limitsOf([noteWith('a', ''), noteWith('b', 'Go')])).toEqual({ a: 72, b: 72 });
  });

  it('NOT-04 AK5: with a single note should change nothing', () => {
    expect(limitsOf([noteWith('a', long), shape])).toEqual({});
  });
});

it('NOT-09 AK5: with a width for a shape and a pad should leave the pad as it is', () => {
  const operations = edit(
    { type: 'resize', width: 340 },
    [shape, testObject('p', 'pad')],
    ['s', 'p'],
  );

  expect(operations).toEqual([{ op: 'set', object: 's', props: { width: 340 } }]);
});
