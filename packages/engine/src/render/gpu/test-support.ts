import { recordOf } from '@zukumi/model';
import type { OpenedDevice } from './open.ts';

interface Call {
  readonly name: string;
  readonly parameters: readonly unknown[];
}

/** What a test wants to know about a graphics device. */
export interface TestDevice {
  readonly device: OpenedDevice;
  readonly calls: readonly Call[];
  /** Everything that takes up memory and has not been given back, by kind. */
  readonly alive: () => string[];
  /** Tells about an error that nobody has asked for. */
  readonly fail: () => void;
  readonly lose: (reason: GPUDeviceLostReason) => void;
}

const passOrders = [
  'beginOcclusionQuery',
  'draw',
  'drawIndexed',
  'drawIndexedIndirect',
  'drawIndirect',
  'end',
  'endOcclusionQuery',
  'executeBundles',
  'insertDebugMarker',
  'popDebugGroup',
  'pushDebugGroup',
  'setBindGroup',
  'setBlendConstant',
  'setIndexBuffer',
  'setPipeline',
  'setScissorRect',
  'setStencilReference',
  'setVertexBuffer',
  'setViewport',
] as const;
const encoderOrders = [
  'clearBuffer',
  'copyBufferToBuffer',
  'copyBufferToTexture',
  'copyTextureToBuffer',
  'copyTextureToTexture',
  'insertDebugMarker',
  'popDebugGroup',
  'pushDebugGroup',
  'resolveQuerySet',
] as const;
const queueOrders = [
  'copyExternalImageToTexture',
  'submit',
  'writeBuffer',
  'writeTexture',
] as const;

const label = '';

function unused(): never {
  throw new Error('No test asks for this.');
}

type Note = (name: string, ...parameters: unknown[]) => void;

/** Buffers and textures, which take up memory until they are given back. */
function createMemory(note: Note) {
  const alive = new Map<object, string>();
  return {
    alive,
    createBuffer: (descriptor: GPUBufferDescriptor): GPUBuffer => {
      note('createBuffer', descriptor);
      const { size, usage } = descriptor;
      const buffer: GPUBuffer = {
        ...{ label, size, usage, mapState: 'unmapped' },
        ...{ getMappedRange: unused, mapAsync: unused, unmap: unused },
        destroy: () => {
          alive.delete(buffer);
        },
      };
      alive.set(buffer, 'Buffer');
      return buffer;
    },
    createTexture: (descriptor: GPUTextureDescriptor): GPUTexture => {
      note('createTexture', descriptor);
      const { format, usage, mipLevelCount = 1 } = descriptor;
      const texture: GPUTexture = {
        ...{ label, format, usage, mipLevelCount, dimension: '2d', sampleCount: 1 },
        ...{ width: 1, height: 1, depthOrArrayLayers: 1 },
        createView: () => ({ label }),
        destroy: () => {
          alive.delete(texture);
        },
      };
      alive.set(texture, 'Texture');
      return texture;
    },
  };
}

function createOrders(note: Note) {
  const noting =
    (name: string) =>
    (...parameters: unknown[]): void => {
      note(name, ...parameters);
    };
  const pass: GPURenderPassEncoder = { label, ...recordOf(passOrders, noting) };
  return {
    createCommandEncoder: (): GPUCommandEncoder => ({
      label,
      ...recordOf(encoderOrders, noting),
      beginComputePass: unused,
      beginRenderPass: (descriptor) => {
        note('beginRenderPass', descriptor);
        return pass;
      },
      finish: () => ({ label }),
    }),
    queue: {
      label,
      ...recordOf(queueOrders, noting),
      onSubmittedWorkDone: () => Promise.resolve(),
    },
  };
}

/** Stands in for the graphics card. It draws nothing, but remembers what was asked of it. */
export function createTestDevice(refused: GPUError | null = null): TestDevice {
  const calls: Call[] = [];
  const events = new EventTarget();
  const lost = Promise.withResolvers<GPUDeviceLostInfo>();
  const note: Note = (name, ...parameters) => {
    calls.push({ name, parameters });
  };
  const { alive, ...memory } = createMemory(note);
  const device: OpenedDevice = {
    ...memory,
    ...createOrders(note),
    lost: lost.promise,
    addEventListener: events.addEventListener.bind(events),
    createRenderPipelineAsync: ({ vertex }) =>
      Promise.resolve({ label: vertex.entryPoint ?? '', getBindGroupLayout: () => ({ label }) }),
    createShaderModule: () => ({ label, getCompilationInfo: unused }),
    createBindGroup: () => ({ label }),
    createBindGroupLayout: () => ({ label }),
    createPipelineLayout: () => ({ label }),
    createSampler: () => ({ label }),
    popErrorScope: () => Promise.resolve(refused),
    pushErrorScope: () => undefined,
    destroy: () => {
      alive.clear();
      lost.resolve({ reason: 'destroyed', message: '' });
    },
  };
  return {
    device,
    calls,
    alive: () => [...alive.values()].toSorted(),
    fail: () => {
      events.dispatchEvent(new Event('uncapturederror'));
    },
    lose: (reason) => {
      lost.resolve({ reason, message: '' });
    },
  };
}
