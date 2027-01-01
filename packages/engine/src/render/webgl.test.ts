import { describe, expect, it, vi } from 'vitest';
import { createPalette } from './palette.ts';
import type { Surface } from './surface.ts';
import { createTestContext, type TestContext } from './test-support.ts';
import { createSurface } from './webgl.ts';

const picture: ImageBitmap = { width: 1, height: 1, close: () => undefined };
const view = { scale: 1, pixelRatio: 1, origin: { x: 0, y: 0 }, width: 800, height: 600 };

function open(change: (context: TestContext) => void = () => undefined) {
  const canvas = { width: 0, height: 0 };
  const context = createTestContext(canvas);
  change(context);
  const onUnexplained = vi.fn<() => void>();
  const surface = createSurface({ getContext: () => context.gl }, 3, onUnexplained);
  if (surface === null) throw new Error('There is no surface.');
  return { surface, context, canvas, onUnexplained };
}

const callsOf = ({ calls }: TestContext, wanted: string) =>
  calls.filter(({ name }) => name === wanted);

function draw(surface: Pick<Surface, 'draw'>): void {
  const pass = { key: 'notes', offset: { x: 0, y: 0 }, lift: 0 };
  surface.draw(view, createPalette('light'), [pass], 'flat');
}

describe('memory of the graphics card', () => {
  it('with the board left should free everything it has taken', () => {
    const { surface, context } = open();
    surface.putPicture('ladder', picture);
    surface.setRectangles('notes', new Uint32Array(8), []);

    surface.destroy();

    expect(context.alive()).toEqual([]);
  });

  it('with the board left should not lose the context on purpose', () => {
    const { surface, context, canvas } = open();
    surface.resize(800, 600);

    surface.destroy();

    expect(callsOf(context, 'getExtension')).toEqual([]);
    expect([canvas.width, canvas.height]).toEqual([1, 1]);
  });

  it('with a picture replaced should free the old one', () => {
    const { surface, context } = open();
    surface.putPicture('ladder', picture);
    const before = context.alive();

    surface.putPicture('ladder', picture);

    expect(context.alive()).toEqual(before);
  });

  it('with rectangles dropped should free them, and nothing for a key it does not know', () => {
    const { surface, context } = open();
    const before = context.alive();
    surface.setRectangles('notes', new Uint32Array(8), []);

    surface.dropRectangles('notes');
    surface.dropRectangles('unknown');

    expect(context.alive()).toEqual(before);
  });

  it('with fewer rectangles than before should reuse the memory they have', () => {
    const { surface, context } = open();
    surface.setRectangles('notes', new Uint32Array(8), []);
    const before = callsOf(context, 'bufferData').length;

    surface.setRectangles('notes', new Uint32Array(4), []);

    expect(callsOf(context, 'bufferData')).toHaveLength(before);
    expect(callsOf(context, 'bufferSubData')).toHaveLength(1);
  });
});

describe('drawing', () => {
  it('with a picture that has not arrived yet should tell the shader that there is none', () => {
    const { surface, context } = open();
    surface.setRectangles('notes', new Uint32Array(8), [{ look: { picture: 'ladder' }, count: 1 }]);
    const hasPicture = () =>
      callsOf(context, 'uniform1i').findLast(({ parameters }) => parameters[0] === 'u_hasPicture')
        ?.parameters[1];
    draw(surface);
    const before = hasPicture();
    surface.putPicture('ladder', picture);

    draw(surface);

    expect([before, hasPicture()]).toEqual([0, 1]);
  });

  it.each([
    ['light', [1], 0],
    ['dark', [3, 1, 2], 1],
  ] as const)(
    'OBJ-06 AK3: with a marker over a note on a %s board should draw it as the ground asks for',
    (theme, parts, clearings) => {
      const { surface, context } = open();
      surface.setRectangles('notes', new Uint32Array(8), [
        { look: 'plain', count: 1 },
        { look: 'marker', count: 1 },
      ]);
      const pass = { key: 'notes', offset: { x: 0, y: 0 }, lift: 0 };

      surface.draw(view, createPalette(theme), [pass], 'flat');

      const drawn = callsOf(context, 'uniform1i')
        .filter(({ parameters: [name, part] }) => name === 'u_part' && part !== 0)
        .map(({ parameters }) => parameters[1]);
      expect(drawn).toEqual(parts);
      expect(
        callsOf(context, 'clear').filter(({ parameters }) => parameters[0] === 'DEPTH_BUFFER_BIT'),
      ).toHaveLength(clearings);
    },
  );

  it('with a layer that has no rectangles should draw the others', () => {
    const { surface, context } = open();

    draw(surface);

    expect(callsOf(context, 'drawArrays')).toHaveLength(1);
    expect(callsOf(context, 'drawArraysInstanced')).toEqual([]);
  });
});

describe('start', () => {
  it('with a browser that offers no graphics card should say so', () => {
    const canvas = { getContext: () => null };

    expect(createSurface(canvas, 3, () => undefined)).toBeNull();
  });

  it('with shaders that do not fit together should fail with the reason', () => {
    expect(() =>
      open((context) => {
        context.isLinked = false;
      }),
    ).toThrow('varying does not match');
  });

  it('with shaders refused without a reason should tell so instead of failing', () => {
    const { onUnexplained } = open((context) => {
      context.isLinked = false;
      context.reason = '';
    });

    expect(onUnexplained).toHaveBeenCalled();
  });

  it('with the context lost meanwhile should leave the rest to whoever watches the canvas', () => {
    expect(() =>
      open((context) => {
        context.isLinked = false;
        context.isLost = true;
      }),
    ).not.toThrow();
  });
});
