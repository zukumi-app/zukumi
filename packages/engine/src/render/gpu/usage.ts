/** Flags of the graphics interface, for which the compiler knows no names. */
export const bufferUsage = { copiedTo: 0x08, vertices: 0x20, uniforms: 0x40 } as const;
export const textureUsage = { copiedTo: 0x02, sampled: 0x04, drawnTo: 0x10 } as const;
export const shaderStage = { vertex: 0x1, fragment: 0x2 } as const;
