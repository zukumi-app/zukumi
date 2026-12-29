import { createPalette } from '../palette.ts';
import type { OpenedSurface } from '../surface.ts';
import { createPipelines, type PipelineDevice } from './pipelines.ts';
import { GpuSurface, type SurfaceDevice, type Target } from './surface.ts';

/** What a surface needs from its device, from the start to the end. */
export type OpenedDevice = SurfaceDevice &
  PipelineDevice &
  Pick<GPUDevice, 'addEventListener' | 'lost' | 'popErrorScope' | 'pushErrorScope'>;

/** The way to the graphics card that a browser offers. */
export interface Entry<Device extends OpenedDevice> {
  readonly getPreferredCanvasFormat: () => GPUTextureFormat;
  readonly requestAdapter: () => Promise<{
    readonly info: Pick<GPUAdapterInfo, 'isFallbackAdapter'>;
    readonly limits: Pick<GPUSupportedLimits, 'maxTextureDimension2D'>;
    readonly requestDevice: (descriptor: GPUDeviceDescriptor) => Promise<Device>;
  } | null>;
}

export interface Opening<Device extends OpenedDevice> {
  readonly entry: Entry<Device>;
  /** Null if nothing can be shown there. */
  readonly createTarget: (device: Device, format: GPUTextureFormat) => Target | null;
  readonly pages: number;
  /** Whether the processor may stand in for the card. That is slow, but needs no card in a test. */
  readonly allowsSoftware?: boolean;
}

/** The other surface draws meanwhile, so a card may take its time to translate the shaders. */
const LONGEST_START = 10_000;

const smallest = { scale: 1, pixelRatio: 1, origin: { x: 0, y: 0 }, width: 1, height: 1 };

/** Null if there is no such graphics card, if it fails, or if it does not answer in time. */
export function openGpuSurface<Device extends OpenedDevice>(
  opening: Opening<Device>,
): Promise<OpenedSurface | null> {
  const { promise, resolve } = Promise.withResolvers<OpenedSurface | null>();
  let isLate = false;
  const timer = setTimeout(() => {
    isLate = true;
    resolve(null);
  }, LONGEST_START);
  const finish = (opened: OpenedSurface | null): void => {
    clearTimeout(timer);
    if (isLate) opened?.surface.destroy();
    resolve(opened);
  };
  // Why it failed does not matter, because the other surface takes over either way.
  start(opening).then(finish, () => {
    finish(null);
  });
  return promise;
}

async function start<Device extends OpenedDevice>({
  entry,
  createTarget,
  pages,
  allowsSoftware = false,
}: Opening<Device>): Promise<OpenedSurface | null> {
  const adapter = await entry.requestAdapter();
  if (adapter === null || (adapter.info.isFallbackAdapter && !allowsSoftware)) return null;
  // Without asking, a window across several large screens would be too wide.
  const { maxTextureDimension2D } = adapter.limits;
  const device = await adapter.requestDevice({ requiredLimits: { maxTextureDimension2D } });
  const failure = watch(device);
  try {
    const format = entry.getPreferredCanvasFormat();
    const target = createTarget(device, format);
    if (target === null) throw new Error('The canvas shows nothing of this device.');
    device.pushErrorScope('validation');
    const surface = new GpuSurface(device, target, await createPipelines(device, format), pages);
    // A device alone proves nothing. Some browsers offer one that cannot draw on a canvas.
    surface.draw(smallest, createPalette('light'), [], 'flat');
    const error = await device.popErrorScope();
    await device.queue.onSubmittedWorkDone();
    if (error !== null || failure.hasHappened()) throw new Error('The first picture failed.');
    return { surface, lost: failure.happened };
  } catch (error) {
    device.destroy();
    throw error;
  }
}

interface Failure {
  readonly happened: Promise<void>;
  readonly hasHappened: () => boolean;
}

/** Notices that the device is gone or has refused something. Giving it back on purpose is neither. */
function watch(device: Pick<GPUDevice, 'addEventListener' | 'lost'>): Failure {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  let hasHappened = false;
  const fail = (): void => {
    hasHappened = true;
    resolve(undefined);
  };
  device.addEventListener('uncapturederror', fail);
  void device.lost.then(({ reason }) => {
    if (reason !== 'destroyed') fail();
  });
  return { happened: promise, hasHappened: () => hasHappened };
}
