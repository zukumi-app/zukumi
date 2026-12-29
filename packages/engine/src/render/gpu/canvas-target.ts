import type { OpenedSurface } from '../surface.ts';
import { openGpuSurface } from './open.ts';
import type { Target } from './surface.ts';

/** Shows the pictures of the device on a canvas. Null if the canvas already belongs to another one. */
export function canvasTarget(
  canvas: HTMLCanvasElement,
  device: GPUDevice,
  format: GPUTextureFormat,
): Target | null {
  const context: unknown = canvas.getContext('webgpu');
  if (!(context instanceof GPUCanvasContext)) return null;
  context.configure({ device, format, alphaMode: 'opaque' });
  return {
    resize: (width, height) => {
      canvas.width = width;
      canvas.height = height;
    },
    view: () => context.getCurrentTexture().createView(),
    release: () => {
      context.unconfigure();
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}

/** Null if the browser has no WebGPU, or only a slow one. */
export async function openOnCanvas(
  canvas: HTMLCanvasElement,
  pages: number,
): Promise<OpenedSurface | null> {
  // Pages without encryption do not have it, whatever the types say.
  if (!('gpu' in navigator)) return null;
  return openGpuSurface({
    entry: navigator.gpu,
    createTarget: (device: GPUDevice, format) => canvasTarget(canvas, device, format),
    pages,
  });
}
