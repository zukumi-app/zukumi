import { describe, expect, it } from 'vitest';
import { createPalette } from '../palette.ts';
import { createPipelines } from './pipelines.ts';
import { GpuSurface } from './surface.ts';
import { createTestDevice, type TestDevice } from './test-support.ts';
import { LAYER_STEP } from './uniforms.ts';

const view = { scale: 1, pixelRatio: 1, origin: { x: 0, y: 0 }, width: 800, height: 600 };
const plain = (count: number) => [{ look: 'plain' as const, count }];
/** Seventeen numbers for each rectangle. */
const rectangles = (count: number) => new Uint32Array(17 * count);

async function open() {
  const test = createTestDevice();
  const target = { resize: () => undefined, view: () => ({ label: '' }), release: () => undefined };
  const pipelines = await createPipelines(test.device, 'bgra8unorm');
  return { surface: new GpuSurface(test.device, target, pipelines, 3), ...test };
}

const callsOf = ({ calls }: Pick<TestDevice, 'calls'>, wanted: string) =>
  calls.filter(({ name }) => name === wanted).map(({ parameters }) => parameters);

const passOf = (key: string) => ({ key, offset: { x: 0, y: 0 }, lift: 0 });

function draw(surface: GpuSurface, keys: readonly string[]): void {
  surface.draw(view, createPalette('light'), keys.map(passOf), 'flat');
}

const labelOf = (value: unknown): unknown =>
  typeof value === 'object' && value !== null && 'label' in value ? value.label : null;

describe('memory of the graphics card', () => {
  it('with the board left should free everything it has taken', async () => {
    const { surface, alive } = await open();
    surface.setRectangles('notes', rectangles(1), plain(1));

    surface.destroy();

    expect(alive()).toEqual([]);
  });

  it('with rectangles dropped should free them, and nothing for a key it does not know', async () => {
    const { surface, alive } = await open();
    const before = alive();
    surface.setRectangles('notes', rectangles(1), plain(1));

    surface.dropRectangles('notes');
    surface.dropRectangles('unknown');

    expect(alive()).toEqual(before);
  });

  it('with fewer rectangles than before should reuse the memory they have', async () => {
    const test = await open();
    test.surface.setRectangles('notes', rectangles(2), plain(2));
    const before = callsOf(test, 'createBuffer').length;

    test.surface.setRectangles('notes', rectangles(1), plain(1));

    expect(callsOf(test, 'createBuffer')).toHaveLength(before);
  });

  it('with more rectangles than before should give the old memory back', async () => {
    const { surface, alive } = await open();
    surface.setRectangles('notes', rectangles(1), plain(1));
    const before = alive();

    surface.setRectangles('notes', rectangles(2), plain(2));

    expect(alive()).toEqual(before);
  });

  it('with more layers than there was room for should free the smaller room', async () => {
    const { surface, alive } = await open();
    const before = alive();

    draw(surface, Array.from({ length: 20 }, String));

    expect(alive()).toEqual(before);
  });
});

describe('drawing', () => {
  it('with two layers should draw the dots, then each layer with its own numbers', async () => {
    const test = await open();
    test.surface.setRectangles('below', rectangles(2), plain(2));
    test.surface.setRectangles('above', rectangles(3), plain(3));

    draw(test.surface, ['below', 'above']);

    expect(callsOf(test, 'draw')).toEqual([[3], [4, 2, 0, 0], [4, 3, 0, 0]]);
    const offsets = callsOf(test, 'setBindGroup').flatMap(([group, , offset]) =>
      group === 0 ? [offset] : [],
    );
    expect(offsets).toEqual([[0], [0], [LAYER_STEP]]);
  });

  it('with a layer that has no rectangles should draw the others', async () => {
    const test = await open();
    test.surface.setRectangles('empty', rectangles(0), []);

    draw(test.surface, ['unknown', 'empty']);

    expect(callsOf(test, 'draw')).toEqual([[3]]);
  });
});

describe('markers', () => {
  it.each([
    ['light', ['boardVertex', 'boardVertex'], 1],
    ['dark', ['boardVertex', 'groundVertex', 'boardVertex', 'boardVertex'], 0],
  ] as const)(
    'OBJ-06 AK3: with a marker on a %s board should draw it as the ground asks for',
    async (theme, ways, depth) => {
      const test = await open();
      test.surface.setRectangles('notes', rectangles(2), [
        { look: 'plain', count: 1 },
        { look: 'marker', count: 1 },
      ]);

      test.surface.draw(view, createPalette(theme), [passOf('notes')], 'flat');

      const drawn = callsOf(test, 'setPipeline').map(([pipeline]) => pipeline);
      expect(drawn.slice(1).map((pipeline) => labelOf(pipeline))).toEqual(ways);
      expect(callsOf(test, 'beginRenderPass').at(-1)).toEqual([
        expect.objectContaining({
          depthStencilAttachment: expect.objectContaining({ depthClearValue: depth }) as unknown,
        }),
      ]);
    },
  );
});

describe('pictures and texts', () => {
  it('with a picture should show it only from its arrival on, with all smaller versions', async () => {
    const test = await open();
    const source: ImageBitmap = { width: 8, height: 4, close: () => undefined };
    test.surface.setRectangles('notes', rectangles(1), [{ look: { picture: 'ladder' }, count: 1 }]);
    const shown = () => callsOf(test, 'setBindGroup').findLast(([group]) => group === 1)?.[1];
    draw(test.surface, ['notes']);
    const before = shown();

    test.surface.putPicture('ladder', source);
    draw(test.surface, ['notes']);

    expect(shown()).not.toBe(before);
    expect(callsOf(test, 'createTexture').at(-1)).toEqual([
      expect.objectContaining({ size: [8, 4], mipLevelCount: 4 }),
    ]);
  });

  it('with a picture replaced and dropped should free it', async () => {
    const { surface, alive } = await open();
    const before = alive();
    const source: ImageBitmap = { width: 8, height: 4, close: () => undefined };

    surface.putPicture('ladder', source);
    surface.putPicture('ladder', source);
    surface.dropPicture('ladder');

    expect(alive()).toEqual(before);
  });

  it('with a text should put it on its page, multiplied with its alpha', async () => {
    const test = await open();
    const source: ImageBitmap = { width: 30, height: 20, close: () => undefined };

    test.surface.putText(2, { x: 5, y: 6 }, source, { width: 10, height: 8 });

    expect(callsOf(test, 'copyExternalImageToTexture')).toEqual([
      [
        { source },
        expect.objectContaining({ origin: [5, 6, 2], premultipliedAlpha: true }),
        [10, 8],
      ],
    ]);
  });
});
