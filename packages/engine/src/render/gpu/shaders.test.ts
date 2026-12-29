import { describe, expect, it } from 'vitest';
import { instanceFields } from '../instances.ts';
import { createPalette } from '../palette.ts';
import { boardFragmentShader as reference } from '../shaders.ts';
import { boardVertexShader as referenceVertex } from '../vertex-shader.ts';
import { boardFragmentShader } from './board-shader.ts';
import { instanceLayout } from './pipelines.ts';
import { layerUniforms, PICTURE_BYTES, pictureUniforms, LAYER_STEP } from './uniforms.ts';
import { boardVertexShader } from './vertex-shader.ts';

const view = { scale: 2, pixelRatio: 1, origin: { x: 0, y: 0 }, width: 800, height: 600 };

describe('what the shaders read', () => {
  it('with the fields of a rectangle should find each where it was written', () => {
    const { attributes, arrayStride } = instanceLayout();

    expect([...attributes].map(({ offset }) => offset)).toEqual([0, 16, 32, 48, 52, 56, 60, 64]);
    expect(arrayStride).toBe(68);
  });

  it.each(instanceFields.map(({ name }, location) => [name, location] as const))(
    'with the field %s should name it like the other shaders do',
    (name, location) => {
      expect(boardVertexShader).toContain(`@location(${String(location)}) ${name}: `);
    },
  );

  it('with a picture should fill the whole space, beginning with its size and scale', () => {
    const numbers = pictureUniforms(view, createPalette('dark'), 'raised');

    expect(numbers.byteLength).toBe(PICTURE_BYTES);
    expect([...numbers.subarray(0, 4)]).toEqual([800, 600, 2, 1]);
  });

  it('with two layers should write each at its own step', () => {
    const numbers = layerUniforms([
      { key: 'a', offset: { x: 1, y: 2 }, lift: 0 },
      { key: 'b', offset: { x: 3, y: 4 }, lift: 1 },
    ]);

    const second = LAYER_STEP / 4;
    expect([...numbers.subarray(0, 3)]).toEqual([1, 2, 0]);
    expect([...numbers.subarray(second, second + 3)]).toEqual([3, 4, 1]);
  });
});

describe('PER-10 AK5: both sets of shaders', () => {
  it.each([
    ['fragment', reference, boardFragmentShader, 25],
    ['vertex', referenceVertex, boardVertexShader, 2],
  ])('with a function in the %s shader should have it in the other', (_, known, own, least) => {
    const wanted = namesIn(known, /^(?:float|vec2|vec4|bool) (\w+)\(/gm);

    expect(wanted.length).toBeGreaterThanOrEqual(least);
    expect(namesIn(own, /^fn (\w+)\(/gm)).toEqual(expect.arrayContaining(wanted));
  });
});

const namesIn = (source: string, pattern: RegExp): string[] =>
  [...source.matchAll(pattern)].flatMap(([, name]) => name ?? []);
