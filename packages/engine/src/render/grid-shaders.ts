export const gridVertexShader = `#version 300 es
layout(location = 0) in vec2 a_corner;

void main() {
  gl_Position = vec4(a_corner, 0.0, 1.0);
}
`;

/** Dots that thin out when zooming out, so that their density stays calm. */
export const gridFragmentShader = `#version 300 es
precision highp float;

uniform float u_height;
uniform vec2 u_offset;
uniform float u_spacing;
uniform float u_pixelRatio;
uniform float u_finerDots;
uniform vec4 u_dot;
uniform vec4 u_ground;

out vec4 o_color;

float dots(vec2 point, float spacing) {
  vec2 nearest = (fract(point / spacing + 0.5) - 0.5) * spacing;
  return clamp(0.5 - (length(nearest) - 1.1 * u_pixelRatio), 0.0, 1.0);
}

void main() {
  vec2 point = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y) - u_offset;
  float dot = max(dots(point, 2.0 * u_spacing), dots(point, u_spacing) * u_finerDots);
  o_color = mix(u_ground, u_dot, dot);
}
`;
