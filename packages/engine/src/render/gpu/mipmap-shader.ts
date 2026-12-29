/** Each pixel is the mean of four pixels of the larger picture. */
export const mipmapShader = `
@group(0) @binding(0) var larger: texture_2d<f32>;
@group(0) @binding(1) var softly: sampler;

struct Place {
  @builtin(position) position: vec4f,
  @location(0) share: vec2f,
}

@vertex fn mipmapVertex(@builtin(vertex_index) index: u32) -> Place {
  let corner = 2.0 * vec2f(f32(index & 1u), f32(index >> 1u));
  return Place(vec4f(corner * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), corner);
}

@fragment fn mipmapFragment(place: Place) -> @location(0) vec4f {
  return textureSampleLevel(larger, softly, place.share, 0.0);
}
`;
