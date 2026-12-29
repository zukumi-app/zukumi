import { mipmapShader } from '../../../../packages/engine/src/render/gpu/mipmap-shader.ts';
import { shaderSource } from '../../../../packages/engine/src/render/gpu/pipelines.ts';
import {
  bufferUsage,
  shaderStage,
  textureUsage,
} from '../../../../packages/engine/src/render/gpu/usage.ts';

/** Everything the browser has to say about the shaders, with the line it means. */
export async function translateShaders(): Promise<string[]> {
  const adapter = await navigator.gpu.requestAdapter();
  if (adapter === null) throw new Error('There is no WebGPU.');
  const device = await adapter.requestDevice();
  const messages: string[] = [];
  for (const code of [shaderSource, mipmapShader]) {
    const { messages: found } = await device.createShaderModule({ code }).getCompilationInfo();
    const lines = code.split('\n');
    messages.push(
      ...found.map(
        ({ type, message, lineNum }) => `${type}: ${message} | ${lines[lineNum - 1]?.trim() ?? ''}`,
      ),
    );
  }
  device.destroy();
  return messages;
}

/** Flags as the engine writes them next to those of the browser. */
export function comparedFlags(): [name: string, own: number, browser: unknown][] {
  const flagOf = (group: string, name: string): unknown => {
    const flags: unknown = Reflect.get(globalThis, group);
    return typeof flags === 'object' && flags !== null ? Reflect.get(flags, name) : undefined;
  };
  return [
    ['COPY_DST of buffers', bufferUsage.copiedTo, flagOf('GPUBufferUsage', 'COPY_DST')],
    ['VERTEX of buffers', bufferUsage.vertices, flagOf('GPUBufferUsage', 'VERTEX')],
    ['UNIFORM', bufferUsage.uniforms, flagOf('GPUBufferUsage', 'UNIFORM')],
    ['COPY_DST of textures', textureUsage.copiedTo, flagOf('GPUTextureUsage', 'COPY_DST')],
    ['TEXTURE_BINDING', textureUsage.sampled, flagOf('GPUTextureUsage', 'TEXTURE_BINDING')],
    ['RENDER_ATTACHMENT', textureUsage.drawnTo, flagOf('GPUTextureUsage', 'RENDER_ATTACHMENT')],
    ['VERTEX', shaderStage.vertex, flagOf('GPUShaderStage', 'VERTEX')],
    ['FRAGMENT', shaderStage.fragment, flagOf('GPUShaderStage', 'FRAGMENT')],
  ];
}
