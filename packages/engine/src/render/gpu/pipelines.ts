import { instanceFields, INSTANCE_BYTES } from '../instances.ts';
import { boardFragmentShader } from './board-shader.ts';
import type { Draw } from './draws.ts';
import { gridShader } from './grid-shader.ts';
import { createMipmapPipeline } from './mipmaps.ts';
import { LAYER_BYTES, uniformStructs } from './uniforms.ts';
import { shaderStage } from './usage.ts';
import { boardVertexShader } from './vertex-shader.ts';

export interface Pipelines {
  /** What every pipeline can read, and the picture that some rectangles show. */
  readonly layouts: { readonly shared: GPUBindGroupLayout; readonly picture: GPUBindGroupLayout };
  readonly grid: GPURenderPipeline;
  /** The ways to draw rectangles. */
  readonly ways: Readonly<Record<Draw['way'], GPURenderPipeline>>;
  readonly mipmaps: GPURenderPipeline;
}

/** What it takes to translate the shaders. */
export type PipelineDevice = Pick<
  GPUDevice,
  | 'createBindGroup'
  | 'createBindGroupLayout'
  | 'createCommandEncoder'
  | 'createPipelineLayout'
  | 'createRenderPipelineAsync'
  | 'createShaderModule'
  | 'queue'
>;

const bindings = `
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<uniform> layer: Layer;
@group(0) @binding(2) var letters: texture_2d_array<f32>;
@group(0) @binding(3) var softly: sampler;
@group(1) @binding(0) var photo: texture_2d<f32>;
@group(1) @binding(1) var<uniform> hasPicture: f32;
`;

export const shaderSource = [
  uniformStructs,
  bindings,
  gridShader,
  boardVertexShader,
  boardFragmentShader,
].join('\n');

/** How exact the ground is known. It only has to tell three values apart. */
export const DEPTH_FORMAT = 'depth32float';
export const PICTURE_FORMAT = 'rgba8unorm';

/** Colours are multiplied with their alpha already. */
const over = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } as const;
const both = { srcFactor: 'one', dstFactor: 'one' } as const;

interface Way {
  readonly vertex: 'boardVertex' | 'groundVertex';
  readonly blend: GPUBlendComponent;
  /** What the ground below has to be for a pixel to be drawn. */
  readonly depthCompare: GPUCompareFunction;
}

const ways: Readonly<Record<Draw['way'], Way>> = {
  board: { vertex: 'boardVertex', blend: over, depthCompare: 'always' },
  ground: { vertex: 'groundVertex', blend: over, depthCompare: 'always' },
  darken: {
    vertex: 'boardVertex',
    blend: { ...both, operation: 'min' },
    depthCompare: 'less-equal',
  },
  shine: {
    vertex: 'boardVertex',
    blend: { ...both, operation: 'max' },
    depthCompare: 'greater-equal',
  },
};

/** Translates the shaders without keeping the page waiting. Fails if the card refuses them. */
export async function createPipelines(
  device: PipelineDevice,
  format: GPUTextureFormat,
): Promise<Pipelines> {
  const module = device.createShaderModule({ code: shaderSource });
  const layouts = { shared: createSharedLayout(device), picture: createPictureLayout(device) };
  const layout = device.createPipelineLayout({
    bindGroupLayouts: [layouts.shared, layouts.picture],
  });
  const create = (way: Draw['way']): Promise<GPURenderPipeline> => {
    const { vertex, blend, depthCompare } = ways[way];
    const isGround = way === 'ground';
    const target = { format, blend: { color: blend, alpha: blend } };
    return device.createRenderPipelineAsync({
      layout,
      vertex: { module, entryPoint: vertex, buffers: [instanceLayout()] },
      fragment: {
        module,
        entryPoint: `${way}Fragment`,
        targets: [isGround ? { ...target, writeMask: 0 } : target],
      },
      primitive: { topology: 'triangle-strip' },
      depthStencil: { format: DEPTH_FORMAT, depthCompare, depthWriteEnabled: isGround },
    });
  };
  const [grid, board, ground, darken, shine, mipmaps] = await Promise.all([
    device.createRenderPipelineAsync({
      layout,
      vertex: { module, entryPoint: 'gridVertex' },
      fragment: { module, entryPoint: 'gridFragment', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: {
        format: DEPTH_FORMAT,
        depthCompare: 'always',
        depthWriteEnabled: false,
      },
    }),
    create('board'),
    create('ground'),
    create('darken'),
    create('shine'),
    createMipmapPipeline(device, PICTURE_FORMAT),
  ]);
  return { layouts, grid, ways: { board, ground, darken, shine }, mipmaps };
}

function createSharedLayout(device: PipelineDevice): GPUBindGroupLayout {
  const { vertex, fragment } = shaderStage;
  return device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: vertex | fragment, buffer: { type: 'uniform' } },
      {
        binding: 1,
        visibility: vertex | fragment,
        buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: LAYER_BYTES },
      },
      { binding: 2, visibility: fragment, texture: { viewDimension: '2d-array' } },
      { binding: 3, visibility: fragment, sampler: { type: 'filtering' } },
    ],
  });
}

function createPictureLayout(device: PipelineDevice): GPUBindGroupLayout {
  const { fragment } = shaderStage;
  return device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: fragment, texture: {} },
      { binding: 1, visibility: fragment, buffer: { type: 'uniform' } },
    ],
  });
}

/** Where the shader finds the fields of a rectangle. */
export function instanceLayout(): GPUVertexBufferLayout {
  let offset = 0;
  const attributes = instanceFields.map(({ size, type }, shaderLocation): GPUVertexAttribute => {
    const attribute = { shaderLocation, offset, format: formatOf(size, type) };
    offset += type === 'color' ? size : size * 4;
    return attribute;
  });
  return { arrayStride: INSTANCE_BYTES, stepMode: 'instance', attributes };
}

function formatOf(size: 1 | 4, type: 'color' | 'float'): GPUVertexFormat {
  if (type === 'color') return 'unorm8x4';
  return size === 1 ? 'float32' : 'float32x4';
}
