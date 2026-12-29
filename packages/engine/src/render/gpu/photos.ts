import type { PictureSource } from '../surface.ts';
import { fillMipmaps, levelsOf } from './mipmaps.ts';
import { PICTURE_FORMAT, type Pipelines } from './pipelines.ts';
import { bufferUsage, textureUsage } from './usage.ts';

type PhotoDevice = Pick<
  GPUDevice,
  | 'createBindGroup'
  | 'createBuffer'
  | 'createCommandEncoder'
  | 'createRenderPipelineAsync'
  | 'createShaderModule'
  | 'createTexture'
  | 'queue'
>;

interface Photo {
  readonly texture: GPUTexture;
  readonly group: GPUBindGroup;
}

/** The pictures of the board on the graphics card, each with smaller versions of itself. */
export class Photos {
  readonly #device: PhotoDevice;
  readonly #pipelines: Pipelines;
  readonly #sampler: GPUSampler;
  readonly #known = new Map<string, Photo>();
  /** Bound while there is no picture, because the shader always wants one. */
  readonly #none: Photo;
  /** Tells the shader whether the picture is there. */
  readonly #isThere: GPUBuffer;

  constructor(device: PhotoDevice, pipelines: Pipelines, sampler: GPUSampler) {
    this.#device = device;
    this.#pipelines = pipelines;
    this.#sampler = sampler;
    this.#isThere = this.#createAnswer(1);
    this.#none = this.#create({ width: 1, height: 1 }, this.#createAnswer(0));
  }

  /** Replaces the picture that was there under the same key. */
  put(key: string, source: PictureSource): void {
    this.drop(key);
    const photo = this.#create(source, this.#isThere);
    this.#known.set(key, photo);
    this.#device.queue.copyExternalImageToTexture(
      { source },
      { texture: photo.texture, premultipliedAlpha: true },
      [source.width, source.height],
    );
    fillMipmaps(this.#device, this.#pipelines.mipmaps, this.#sampler, photo.texture);
  }

  drop(key: string): void {
    this.#known.get(key)?.texture.destroy();
    this.#known.delete(key);
  }

  /** What the shader reads for the picture, whether or not it has arrived. */
  groupOf(key: string | null): GPUBindGroup {
    return ((key === null ? undefined : this.#known.get(key)) ?? this.#none).group;
  }

  #create({ width, height }: { width: number; height: number }, isThere: GPUBuffer): Photo {
    const texture = this.#device.createTexture({
      size: [width, height],
      format: PICTURE_FORMAT,
      mipLevelCount: levelsOf(width, height),
      usage: textureUsage.sampled | textureUsage.copiedTo | textureUsage.drawnTo,
    });
    const group = this.#device.createBindGroup({
      layout: this.#pipelines.layouts.picture,
      entries: [
        { binding: 0, resource: texture.createView() },
        { binding: 1, resource: { buffer: isThere } },
      ],
    });
    return { texture, group };
  }

  #createAnswer(value: number): GPUBuffer {
    const numbers = new Float32Array([value, 0, 0, 0]);
    const buffer = this.#device.createBuffer({
      size: numbers.byteLength,
      usage: bufferUsage.uniforms | bufferUsage.copiedTo,
    });
    this.#device.queue.writeBuffer(buffer, 0, numbers);
    return buffer;
  }
}
