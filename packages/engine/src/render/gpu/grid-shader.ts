/** Draws one large triangle that covers the whole scene. */
export const gridShader = `
@vertex fn gridVertex(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let corner = vec2f(f32(index & 1u), f32(index >> 1u));
  return vec4f(corner * 4.0 - 1.0, 0.0, 1.0);
}

fn dots(point: vec2f, spacing: f32) -> f32 {
  let nearest = (fract(point / spacing + 0.5) - 0.5) * spacing;
  return clamp(0.5 - (length(nearest) - 1.1 * scene.view.w), 0.0, 1.0);
}

@fragment fn gridFragment(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let point = position.xy - scene.grid.xy;
  let spacing = scene.grid.z;
  let strength = max(dots(point, 2.0 * spacing), dots(point, spacing) * scene.grid.w);
  return mix(scene.ground, scene.gridDot, strength);
}
`;
