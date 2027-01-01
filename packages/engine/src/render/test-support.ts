import { recordOf } from '@zukumi/model';
import type { GraphicsCard } from './webgl-card.ts';

/** What a test wants to know about a graphics context. */
export interface TestContext {
  readonly gl: GraphicsCard;
  /** Everything created and not deleted yet, by kind, for example `Texture`. */
  readonly alive: () => string[];
  readonly calls: { readonly name: string; readonly parameters: readonly unknown[] }[];
  isLinked: boolean;
  isLost: boolean;
  /** Why the shaders do not fit together. */
  reason: string;
}

const numbers = [
  'ALWAYS',
  'ARRAY_BUFFER',
  'BLEND',
  'CLAMP_TO_EDGE',
  'COLOR_ATTACHMENT0',
  'COLOR_BUFFER_BIT',
  'DEPTH_BUFFER_BIT',
  'DEPTH_TEST',
  'DYNAMIC_DRAW',
  'FLOAT',
  'FRAGMENT_SHADER',
  'FRAMEBUFFER',
  'FUNC_ADD',
  'GEQUAL',
  'LEQUAL',
  'LINEAR',
  'LINEAR_MIPMAP_LINEAR',
  'LINK_STATUS',
  'MAX',
  'MIN',
  'ONE',
  'ONE_MINUS_SRC_ALPHA',
  'RGBA',
  'RGBA8',
  'STATIC_DRAW',
  'TEXTURE0',
  'TEXTURE_2D',
  'TEXTURE_2D_ARRAY',
  'TEXTURE_MAG_FILTER',
  'TEXTURE_MIN_FILTER',
  'TEXTURE_WRAP_S',
  'TEXTURE_WRAP_T',
  'TRIANGLES',
  'TRIANGLE_STRIP',
  'UNPACK_PREMULTIPLY_ALPHA_WEBGL',
  'UNSIGNED_BYTE',
  'VERTEX_SHADER',
] as const;
const makers = [
  'createBuffer',
  'createFramebuffer',
  'createProgram',
  'createShader',
  'createTexture',
  'createVertexArray',
] as const;
const removers = [
  'deleteBuffer',
  'deleteFramebuffer',
  'deleteProgram',
  'deleteShader',
  'deleteTexture',
  'deleteVertexArray',
] as const;
const orders = [
  'activeTexture',
  'attachShader',
  'bindBuffer',
  'bindFramebuffer',
  'bindTexture',
  'bindVertexArray',
  'blendEquation',
  'blendFunc',
  'bufferData',
  'bufferSubData',
  'clear',
  'clearDepth',
  'colorMask',
  'compileShader',
  'depthFunc',
  'depthMask',
  'disable',
  'drawArrays',
  'drawArraysInstanced',
  'enable',
  'enableVertexAttribArray',
  'framebufferTextureLayer',
  'generateMipmap',
  'linkProgram',
  'pixelStorei',
  'shaderSource',
  'texImage2D',
  'texParameteri',
  'texStorage3D',
  'texSubImage3D',
  'uniform1f',
  'uniform1i',
  'uniform2f',
  'uniform3f',
  'uniform4fv',
  'useProgram',
  'vertexAttribDivisor',
  'vertexAttribPointer',
  'viewport',
] as const;

/** Larger than anything a test hands over, so that no other number looks like a constant. */
const FIRST_NUMBER = 1_000_000;
const names = new Map<unknown, string>(numbers.map((name, index) => [FIRST_NUMBER + index, name]));

/**
 * Stands in for the graphics card. It draws nothing, but remembers what was asked of it and what
 * takes up memory. Constants are noted with their names.
 */
export function createTestContext(canvas = { width: 0, height: 0 }): TestContext {
  const alive = new Map<object, string>();
  const calls: { name: string; parameters: unknown[] }[] = [];
  const state = { isLinked: true, isLost: false, reason: 'varying does not match' };
  const note = (name: string, ...given: unknown[]): void => {
    calls.push({ name, parameters: given.map((value) => names.get(value) ?? value) });
  };
  const gl: GraphicsCard = {
    canvas,
    ...recordOf(numbers, (name) => FIRST_NUMBER + numbers.indexOf(name)),
    ...recordOf(makers, (name) => (...parameters: unknown[]) => {
      note(name, ...parameters);
      const created = { kind: name.slice('create'.length) };
      alive.set(created, created.kind);
      return created;
    }),
    ...recordOf(removers, (name) => (removed: object | null) => {
      note(name, removed);
      if (removed !== null) alive.delete(removed);
    }),
    ...recordOf(orders, (name) => (...parameters: unknown[]) => {
      note(name, ...parameters);
    }),
    getProgramParameter: () => state.isLinked,
    getProgramInfoLog: () => state.reason,
    getUniformLocation: (...[, name]) => name,
    isContextLost: () => state.isLost,
  };
  return Object.assign(state, { gl, calls, alive: () => [...alive.values()].toSorted() });
}
