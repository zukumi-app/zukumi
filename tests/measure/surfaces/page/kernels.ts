import { openGpuSurface } from '../../../../packages/engine/src/render/gpu/open.ts';
import { bufferUsage, textureUsage } from '../../../../packages/engine/src/render/gpu/usage.ts';
import type { Surface } from '../../../../packages/engine/src/render/surface.ts';
import { createSurface } from '../../../../packages/engine/src/render/webgl.ts';

export type Kind = 'webgl2' | 'webgpu';

/** A surface whose pictures nobody sees, but that can be asked for them. */
export interface Kernel {
  readonly surface: Surface;
  /** Resolves once the graphics card has drawn everything. */
  readonly finish: () => Promise<void>;
  /** Red, green, blue and alpha of the last picture, row by row from the top. */
  readonly read: () => Promise<Uint8Array>;
}

const PAGES = 8;
/** Flags that only reading back needs. */
const READ_FROM_TEXTURE = 0x01;
const READ_BY_PAGE = 0x01;
/** Rows of a texture begin at multiples of this many bytes in a buffer. */
const ROW_STEP = 256;

/** The name of the card behind it. Null if the browser offers no such way. */
export async function cardOf(kind: Kind): Promise<string | null> {
  if (kind === 'webgl2') {
    const gl = document.createElement('canvas').getContext('webgl2');
    const names = gl?.getExtension('WEBGL_debug_renderer_info');
    if (gl === null || names === null || names === undefined) return null;
    return String(gl.getParameter(names.UNMASKED_RENDERER_WEBGL));
  }
  // Browsers without it lack the whole entry, whatever its type says.
  if (!('gpu' in navigator)) return null;
  const adapter = await navigator.gpu.requestAdapter();
  if (adapter === null) return null;
  const { vendor, architecture, isFallbackAdapter } = adapter.info;
  return `${vendor} ${architecture}${isFallbackAdapter ? ', by the processor' : ''}`;
}

export function openKernel(kind: Kind): Promise<Kernel> {
  return kind === 'webgl2' ? Promise.resolve(openWebGl()) : openWebGpu();
}

function openWebGl(): Kernel {
  const canvas = document.createElement('canvas');
  const surface = createSurface(canvas, PAGES, () => {
    throw new Error('The graphics card refused the shaders without a reason.');
  });
  const gl = canvas.getContext('webgl2');
  if (surface === null || gl === null) throw new Error('There is no WebGL 2.');
  const read = (width: number, height: number): Uint8Array => {
    const bytes = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    return bytes;
  };
  return {
    surface,
    finish: () => {
      // The browser only waits for the card if it wants something back.
      read(1, 1);
      return Promise.resolve();
    },
    read: () => Promise.resolve(turnedOver(read(canvas.width, canvas.height), canvas.width)),
  };
}

/** Counts rows from the other end. */
function turnedOver(bytes: Uint8Array, width: number): Uint8Array {
  const turned = new Uint8Array(bytes.length);
  const row = width * 4;
  for (let start = 0; start < bytes.length; start += row) {
    turned.set(bytes.subarray(start, start + row), bytes.length - row - start);
  }
  return turned;
}

async function openWebGpu(): Promise<Kernel> {
  let device: GPUDevice | null = null;
  let texture: GPUTexture | null = null;
  const opened = await openGpuSurface<GPUDevice>({
    entry: {
      // The order in which the other one is read.
      getPreferredCanvasFormat: () => 'rgba8unorm',
      requestAdapter: () => navigator.gpu.requestAdapter(),
    },
    createTarget: (own, format) => {
      device = own;
      const create = (width: number, height: number): GPUTexture =>
        own.createTexture({
          size: [width, height],
          format,
          usage: textureUsage.drawnTo | READ_FROM_TEXTURE,
        });
      texture = create(1, 1);
      return {
        resize: (width, height) => {
          texture?.destroy();
          texture = create(width, height);
        },
        view: () => (texture ?? create(1, 1)).createView(),
        release: () => texture?.destroy(),
      };
    },
    pages: PAGES,
    allowsSoftware: true,
  });
  if (opened === null) throw new Error('There is no WebGPU.');
  const present = () => {
    if (device === null || texture === null) throw new Error('There is no picture.');
    return { device, texture };
  };
  return {
    surface: opened.surface,
    finish: () => present().device.queue.onSubmittedWorkDone(),
    read: () => {
      const { device: own, texture: picture } = present();
      return readTexture(own, picture);
    },
  };
}

async function readTexture(device: GPUDevice, texture: GPUTexture): Promise<Uint8Array> {
  const { width, height } = texture;
  const row = width * 4;
  const step = Math.ceil(row / ROW_STEP) * ROW_STEP;
  const buffer = device.createBuffer({
    size: step * height,
    usage: bufferUsage.copiedTo | READ_BY_PAGE,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: step }, [width, height]);
  device.queue.submit([encoder.finish()]);
  await buffer.mapAsync(READ_BY_PAGE);
  const rows = new Uint8Array(buffer.getMappedRange());
  const bytes = new Uint8Array(row * height);
  for (let index = 0; index < height; index += 1) {
    bytes.set(rows.subarray(index * step, index * step + row), index * row);
  }
  buffer.destroy();
  return bytes;
}
