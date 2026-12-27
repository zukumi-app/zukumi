import type { Id, Rect } from '@zukumi/model';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { frameAround } from './frame.ts';
import { changeLayers, type Layered, type LayerChange } from './layers.ts';

const seed = 20_261_223;

function layer(id: Id, x: number, values: Partial<Layered> = {}): Layered {
  return { id, rect: { x, y: 0, width: 100, height: 100 }, parent: null, order: '', ...values };
}

/** Gives the layers ascending keys, from bottom to top. */
function stacked(...layers: Layered[]): Layered[] {
  return layers.map((each, index) => ({ ...each, order: `V0000${String(index)}` }));
}

/** Ids from bottom to top after the change. */
function order(layers: readonly Layered[], changed: ReadonlyMap<Id, string>): string {
  return layers
    .map(({ id, order: before }) => ({ id, order: changed.get(id) ?? before }))
    .sort((a, b) => (a.order === b.order ? (a.id < b.id ? -1 : 1) : a.order < b.order ? -1 : 1))
    .map(({ id }) => id)
    .join('');
}

function change(selected: Id[], layers: readonly Layered[], to: LayerChange): string {
  return order(layers, changeLayers(new Set(selected), layers, to));
}

describe('layers', () => {
  // The objects b and d overlap a, the others lie elsewhere.
  const board = stacked(
    layer('a', 0),
    layer('b', 50),
    layer('c', 500),
    layer('d', 90),
    layer('e', 900),
  );

  it('ZFL-08 AK3: with "front" should pass the topmost overlapping object only', () => {
    expect(change(['a'], board, 'front')).toBe('bcdae');
  });

  it('ZFL-08 AK3: with "back" should pass the lowest overlapping object only', () => {
    const others = stacked(layer('e', 900), layer('b', 50), layer('c', 500), layer('a', 0));

    expect(change(['a'], others, 'back')).toBe('eabc');
  });

  it('ZFL-08 AK3: with nothing overlapping above should change nothing', () => {
    expect(changeLayers(new Set(['e']), board, 'back')).toEqual(new Map());
  });

  it('ZFL-08 AK3: with the object above all overlapping ones already should change nothing', () => {
    expect(changeLayers(new Set(['d']), board, 'front')).toEqual(new Map());
  });

  it('ZFL-08 AK3: with one selected object above and one below should move the lower one only', () => {
    const changed = changeLayers(new Set(['a', 'e']), board, 'front');

    expect([...changed.keys()]).toEqual(['a']);
  });

  it('ZFL-08 AK3: with several selected should keep their order', () => {
    expect(change(['a', 'c'], board, 'front')).toBe('bdace');
  });

  it('ZFL-08 AK6: with "top" should pass every object', () => {
    expect(change(['a'], board, 'top')).toBe('bcdea');
  });

  it('ZFL-08 AK6: with "bottom" should go below every object', () => {
    expect(change(['c', 'e'], board, 'bottom')).toBe('ceabd');
  });

  it('ZFL-08 AK6: with an object in a frame should stay within its content', () => {
    const inFrame = { parent: 'f' };
    const layers = stacked(
      layer('f', 0),
      layer('a', 0, inFrame),
      layer('b', 0, inFrame),
      layer('c', 0),
    );

    const changed = changeLayers(new Set(['a']), layers, 'top');

    expect(
      order(
        layers.filter(({ parent }) => parent === 'f'),
        changed,
      ),
    ).toBe('ba');
    expect([...changed.keys()]).toEqual(['a']);
  });

  it('ZFL-08 AK3: with equal keys above should make room between them', () => {
    const same = { order: 'V00000' };
    const layers = [
      layer('a', 0, same),
      layer('b', 50, same),
      layer('c', 500, same),
      layer('d', 500, { order: 'V00001' }),
    ];

    expect(change(['a'], layers, 'front')).toBe('bacd');
  });

  it('ZFL-08 AK3: with many objects between two layers should keep keys short and in order', () => {
    const many = Array.from({ length: 2_000 }, (_, index) => layer(`m${String(index)}`, 0));
    const orders = [...many.map(() => 'V00000'), 'V00001', 'V00002'];
    const layers = [...many, layer('x', 0), layer('y', 900)].map((each, index) => ({
      ...each,
      order: orders[index] ?? '',
    }));

    const keys = [...changeLayers(new Set(many.map(({ id }) => id)), layers, 'front').values()];

    expect(keys.toSorted()).toEqual(keys);
    expect(new Set(keys).size).toBe(2_000);
    expect(Math.max(...keys.map(({ length }) => length))).toBeLessThan(12);
  });

  it('ZFL-08 AK6: with everything selected should change nothing', () => {
    expect(changeLayers(new Set(['a', 'b', 'c', 'd', 'e']), board, 'top')).toEqual(new Map());
  });

  it('ZFL-08 AK3: with any board should keep the order of overlapping others', () => {
    const boards = fc
      .array(fc.nat(600), { minLength: 1, maxLength: 9 })
      .map((places) => stacked(...places.map((x, index) => layer('abcdefghi'.charAt(index), x))));
    const changes = fc.constantFrom<LayerChange[]>('front', 'back', 'top', 'bottom');
    fc.assert(
      fc.property(boards, fc.nat(8), changes, (layers, pick, to) => {
        const own = layers[pick % layers.length]?.id ?? '';
        const result = change([own], layers, to);
        expect(result.replace(own, '')).toBe(
          layers
            .map(({ id }) => id)
            .join('')
            .replace(own, ''),
        );
      }),
      { seed, numRuns: 500 },
    );
  });
});

describe('frame around a selection', () => {
  function at(x: number, y: number, width = 100, height = 100): { rect: Rect } {
    return { rect: { x, y, width, height } };
  }

  it('OBJ-05 AK4: with two objects should leave a margin of 40 around them', () => {
    const layers = stacked(layer('a', 0, at(0, 0)), layer('b', 0, at(300, 200)));

    expect(frameAround(new Set(['a', 'b']), layers)?.rect).toEqual({
      x: -40,
      y: -40,
      width: 480,
      height: 380,
    });
  });

  it('OBJ-05 AK4: with another object completely inside should take it in as well', () => {
    const layers = stacked(
      layer('a', 0, at(0, 0)),
      layer('inside', 0, at(150, 100, 50, 50)),
      layer('partly', 0, at(400, 0)),
      layer('b', 0, at(300, 200)),
    );

    expect(frameAround(new Set(['a', 'b']), layers)?.content).toEqual(['a', 'inside', 'b']);
  });

  it('OBJ-05 AK4: with content in the middle of the layers should go right below it', () => {
    const layers = stacked(layer('under', 900), layer('a', 0), layer('over', 900), layer('b', 200));

    const frame = frameAround(new Set(['a', 'b']), layers);

    expect(frame?.order).toBeDefined();
    expect('V00000' < (frame?.order ?? '') && (frame?.order ?? '') < 'V00002').toBe(true);
  });

  it('OBJ-05 AK3: with a selection within a frame should become a part of that frame', () => {
    const inOuter = { parent: 'outer' };
    const layers = stacked(
      layer('outer', 0, at(-500, -500, 2_000, 2_000)),
      layer('a', 0, inOuter),
      layer('b', 200, inOuter),
    );

    expect(frameAround(new Set(['a', 'b']), layers)).toMatchObject({
      parent: 'outer',
      content: ['a', 'b'],
    });
  });

  it('OBJ-05 AK3: with objects at different depths should use the frame around all of them', () => {
    const layers = stacked(
      layer('outer', 0, at(-500, -500, 2_000, 2_000)),
      layer('inner', 0, { ...at(-300, 0, 410, 100), parent: 'outer' }),
      layer('a', 0, { parent: 'inner' }),
      layer('b', 200, { parent: 'outer' }),
    );

    expect(frameAround(new Set(['a', 'b']), layers)).toMatchObject({
      parent: 'outer',
      content: ['b', 'a'],
    });
  });

  it('OBJ-05 AK4: with a frame taken in should leave the selected object in it', () => {
    const layers = stacked(
      layer('frame', 0, at(0, 0, 150, 150)),
      layer('a', 0, { ...at(10, 10), parent: 'frame' }),
      layer('b', 0, at(300, 0)),
    );

    expect(frameAround(new Set(['a', 'b']), layers)?.content).toEqual(['frame', 'b']);
  });

  it('OBJ-05 AK4: with a selected frame should leave its content to it', () => {
    const layers = stacked(
      layer('frame', 0, at(0, 0, 500, 500)),
      layer('content', 0, { parent: 'frame' }),
    );

    expect(frameAround(new Set(['frame', 'content']), layers)?.content).toEqual(['frame']);
  });

  it('with nothing selected should return nothing', () => {
    expect(frameAround(new Set(), stacked(layer('a', 0)))).toBeNull();
  });
});
