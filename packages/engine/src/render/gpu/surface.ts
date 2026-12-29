import type { Point } from '@zukumi/model';
import { INSTANCE_BYTES, type Run } from '../instances.ts';
import { markerShine } from '../marker-look.ts';
import type { Palette } from '../palette.ts';
import type { Paper, Pass, PictureSource, Surface } from '../surface.ts';
import { PAGE_SIDE, type PixelView } from '../text-atlas.ts';
import { drawsOf } from './draws.ts';
import { Photos } from './photos.ts';
import { DEPTH_FORMAT, type Pipelines } from './pipelines.ts';
import {
  LAYER_BYTES,
  LAYER_STEP,
  layerUniforms,
  PICTURE_BYTES,
  pictureUniforms,
} from './uniforms.ts';
import { bufferUsage, textureUsage } from './usage.ts';

/** What a surface asks the graphics card for. */
export type SurfaceDevice = Pick<
  GPUDevice,
  | 'createBindGroup'
  | 'createBuffer'
  | 'createCommandEncoder'
  | 'createRenderPipelineAsync'
  | 'createSampler'
  | 'createShaderModule'
  | 'createTexture'
  | 'destroy'
  | 'queue'
>;

/** Where the pictures go: the canvas of the board, or a texture that a test reads. */
export interface Target {
  readonly resize: (width: number, height: number) => void;
  /** Another one for each picture. */
  readonly view: () => GPUTextureView;
  readonly release: () => void;
}

interface Rectangles {
  buffer: GPUBuffer;
  runs: readonly Run[];
}

/** Everything of a picture that changes with it, and what the shaders read of it. */
interface Shared {
  readonly layers: GPUBuffer;
  readonly group: GPUBindGroup;
}

/** Layers there is room for at first. A board has few of them. */
const USUAL_LAYERS = 8;

export class GpuSurface implements Surface {
  readonly #device: SurfaceDevice;
  readonly #target: Target;
  readonly #pipelines: Pipelines;
  readonly #picture: GPUBuffer;
  readonly #text: GPUTexture;
  readonly #sampler: GPUSampler;
  readonly #rectangles = new Map<string, Rectangles>();
  readonly #photos: Photos;
  #shared: Shared;
  /** Remembers for each pixel whether it is bright. As large as the picture. */
  #ground: GPUTexture | null = null;

  constructor(device: SurfaceDevice, target: Target, pipelines: Pipelines, pages: number) {
    this.#device = device;
    this.#target = target;
    this.#pipelines = pipelines;
    this.#picture = device.createBuffer({
      size: PICTURE_BYTES,
      usage: bufferUsage.uniforms | bufferUsage.copiedTo,
    });
    this.#text = device.createTexture({
      size: [PAGE_SIDE, PAGE_SIDE, pages],
      format: 'rgba8unorm',
      usage: textureUsage.sampled | textureUsage.copiedTo | textureUsage.drawnTo,
    });
    this.#sampler = device.createSampler({
      ...{ minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear' },
    });
    this.#photos = new Photos(device, pipelines, this.#sampler);
    this.#shared = this.#shareLayers(USUAL_LAYERS);
    this.resize(1, 1);
  }

  resize(width: number, height: number): void {
    this.#target.resize(width, height);
    this.#ground?.destroy();
    this.#ground = this.#device.createTexture({
      size: [width, height],
      format: DEPTH_FORMAT,
      usage: textureUsage.drawnTo,
    });
  }

  setRectangles(key: string, data: Uint32Array<ArrayBuffer>, given: readonly Run[]): void {
    const runs = given.map((run) => ({ ...run }));
    let rectangles = this.#rectangles.get(key);
    if (rectangles === undefined || rectangles.buffer.size < data.byteLength) {
      rectangles?.buffer.destroy();
      rectangles = { buffer: this.#createRectangles(data.byteLength), runs };
      this.#rectangles.set(key, rectangles);
    }
    rectangles.runs = runs;
    this.#device.queue.writeBuffer(rectangles.buffer, 0, data);
  }

  dropRectangles(key: string): void {
    this.#rectangles.get(key)?.buffer.destroy();
    this.#rectangles.delete(key);
  }

  putText(
    page: number,
    spot: Point,
    source: PictureSource,
    { width, height }: { width: number; height: number },
  ): void {
    this.#device.queue.copyExternalImageToTexture(
      { source },
      { texture: this.#text, origin: [spot.x, spot.y, page], premultipliedAlpha: true },
      [width, height],
    );
  }

  putPicture(key: string, source: PictureSource): void {
    this.#photos.put(key, source);
  }

  dropPicture(key: string): void {
    this.#photos.drop(key);
  }

  draw(view: PixelView, palette: Palette, passes: readonly Pass[], paper: Paper): void {
    const { queue } = this.#device;
    if (passes.length * LAYER_STEP > this.#shared.layers.size) {
      this.#shared.layers.destroy();
      this.#shared = this.#shareLayers(2 * passes.length);
    }
    queue.writeBuffer(this.#picture, 0, pictureUniforms(view, palette, paper));
    queue.writeBuffer(this.#shared.layers, 0, layerUniforms(passes));
    const lastMarked = markerShine[palette.theme] === 0 ? -1 : this.#lastMarked(passes);
    const encoder = this.#device.createCommandEncoder();
    const pass = this.#beginPass(encoder, lastMarked !== -1);
    pass.setBindGroup(0, this.#shared.group, [0]);
    pass.setBindGroup(1, this.#photos.groupOf(null));
    pass.setPipeline(this.#pipelines.grid);
    pass.draw(3);
    passes.forEach(({ key }, index) => {
      const rectangles = this.#rectangles.get(key);
      if (rectangles === undefined) return;
      pass.setBindGroup(0, this.#shared.group, [index * LAYER_STEP]);
      pass.setVertexBuffer(0, rectangles.buffer);
      for (const { way, first, count, picture } of drawsOf(rectangles.runs, index <= lastMarked)) {
        pass.setPipeline(this.#pipelines.ways[way]);
        if (picture !== null) pass.setBindGroup(1, this.#photos.groupOf(picture));
        pass.draw(4, count, 0, first);
      }
    });
    pass.end();
    queue.submit([encoder.finish()]);
  }

  /** Whatever was created with the device goes with it. */
  destroy(): void {
    this.#rectangles.clear();
    this.#target.release();
    this.#device.destroy();
  }

  /** The last layer with a marker, because only markers that shine have to know what lies below. */
  #lastMarked(passes: readonly Pass[]): number {
    return passes.findLastIndex(({ key }) =>
      (this.#rectangles.get(key)?.runs ?? []).some(({ look }) => look === 'marker'),
    );
  }

  #beginPass(encoder: GPUCommandEncoder, knowsGround: boolean): GPURenderPassEncoder {
    if (this.#ground === null) throw new Error('The picture has no size yet.');
    return encoder.beginRenderPass({
      // The dots cover everything that was there before.
      colorAttachments: [{ view: this.#target.view(), loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: {
        view: this.#ground.createView(),
        // What nobody has drawn on is dark, unless all of it counts as bright.
        depthClearValue: knowsGround ? 0 : 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });
  }

  #createRectangles(bytes: number): GPUBuffer {
    return this.#device.createBuffer({
      size: Math.max(bytes, INSTANCE_BYTES),
      usage: bufferUsage.vertices | bufferUsage.copiedTo,
    });
  }

  #shareLayers(count: number): Shared {
    const layers = this.#device.createBuffer({
      size: count * LAYER_STEP,
      usage: bufferUsage.uniforms | bufferUsage.copiedTo,
    });
    const group = this.#device.createBindGroup({
      layout: this.#pipelines.layouts.shared,
      entries: [
        { binding: 0, resource: { buffer: this.#picture } },
        { binding: 1, resource: { buffer: layers, size: LAYER_BYTES } },
        { binding: 2, resource: this.#text.createView({ dimension: '2d-array' }) },
        { binding: 3, resource: this.#sampler },
      ],
    });
    return { layers, group };
  }
}
