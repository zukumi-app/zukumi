import { mipmapShader } from './mipmap-shader.ts';

type MipmapDevice = Pick<
  GPUDevice,
  | 'createBindGroup'
  | 'createCommandEncoder'
  | 'createRenderPipelineAsync'
  | 'createShaderModule'
  | 'queue'
>;

/** How often a picture can be halved until a single pixel is left, with the picture itself. */
export function levelsOf(width: number, height: number): number {
  return Math.floor(Math.log2(Math.max(width, height))) + 1;
}

export function createMipmapPipeline(
  device: MipmapDevice,
  format: GPUTextureFormat,
): Promise<GPURenderPipeline> {
  const module = device.createShaderModule({ code: mipmapShader });
  return device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'mipmapVertex' },
    fragment: { module, entryPoint: 'mipmapFragment', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  });
}

/** Fills all smaller versions of a texture from its largest one. */
export function fillMipmaps(
  device: MipmapDevice,
  pipeline: GPURenderPipeline,
  sampler: GPUSampler,
  texture: GPUTexture,
): void {
  const encoder = device.createCommandEncoder();
  const viewOf = (level: number): GPUTextureView =>
    texture.createView({ baseMipLevel: level, mipLevelCount: 1 });
  for (let level = 1; level < texture.mipLevelCount; level += 1) {
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: viewOf(level), loadOp: 'clear', storeOp: 'store' }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: viewOf(level - 1) },
          { binding: 1, resource: sampler },
        ],
      }),
    );
    pass.draw(3);
    pass.end();
  }
  device.queue.submit([encoder.finish()]);
}
