import { BRIGHT, brightness, LEAST_COVERING } from './marker-look.ts';
import { sheetLook } from './paper-look.ts';
import { float } from './shader-number.ts';
import { SMALLEST_READABLE } from './text-atlas.ts';

/** Names and order match the fields of an instance, numbers match its forms. */
export const boardVertexShader = `#version 300 es
precision highp float;

layout(location = 0) in vec4 a_rect;
layout(location = 1) in vec4 a_form;
layout(location = 2) in vec4 a_texture;
layout(location = 3) in float a_page;
layout(location = 4) in float a_opacity;
layout(location = 5) in float a_turn;
layout(location = 6) in vec4 a_fill;
layout(location = 7) in vec4 a_line;

uniform vec2 u_canvas;
uniform vec2 u_offset;
uniform float u_scale;
uniform float u_pixelRatio;
uniform float u_lift;
uniform float u_raised;
uniform vec3 u_paperShadow;
uniform highp int u_part;

out vec2 v_point;
flat out vec2 v_half;
flat out vec4 v_form;
out vec3 v_texture;
flat out vec4 v_fill;
flat out vec4 v_line;
flat out vec2 v_down;
// Directions of the lines at which a piece of a ribbon ends, zero for a round end.
flat out vec4 v_cuts;

const float SMALLEST_READABLE = ${float(SMALLEST_READABLE)};
const float FAR_SHADOW = ${float(sheetLook.farShadow)};
const float BRIGHT = ${float(BRIGHT)};
const float LEAST_COVERING = ${float(LEAST_COVERING)};
const vec3 BRIGHTNESS = vec3(${float(brightness.red)}, ${float(brightness.green)}, ${float(brightness.blue)});

// Corners of a triangle, a rim or a line. The point in return runs along and to the left of the edge.
vec2 pieceCorner(int form, vec2 corner, float width, out vec2 local, out float edge) {
  vec2 a = a_rect.xy * u_scale + u_offset;
  vec2 b = a_rect.zw * u_scale + u_offset;
  bool isEnd = corner.x > 0.5;
  local = vec2(0.0);
  edge = 0.0;
  if (form == 8) return corner.y > 0.5 ? a_texture.xy * u_scale + u_offset : (isEnd ? b : a);

  edge = length(b - a);
  vec2 along = (b - a) / edge;
  vec2 left = vec2(along.y, -along.x);
  float reach = 0.5 * (width == 0.0 ? 0.0 : max(width, 1.0)) + 1.0;
  vec2 at = isEnd ? b : a;
  vec2 other = isEnd ? a_texture.zw : a_texture.xy;
  vec2 position;
  if (form == 9) {
    vec2 inside = other * u_scale + u_offset;
    vec2 outwards = at - inside;
    position = corner.y > 0.5 ? inside : at + outwards * reach / dot(outwards, left);
  } else {
    float side = corner.y > 0.5 ? -1.0 : 1.0;
    vec2 roundEnd = side * left + (isEnd ? along : -along);
    position = at + (other == vec2(0.0) ? roundEnd : side * other) * reach;
  }
  local = vec2(dot(position - a, along), dot(position - a, left));
  return position;
}

// Room for a piece of a ribbon with its round ends. A single dot has no direction of its own.
vec2 ribbonCorner(vec2 corner, float reach, out vec2 local, out float edge, out vec4 cuts) {
  vec2 a = a_rect.xy * u_scale + u_offset;
  vec2 way = a_rect.zw * u_scale + u_offset - a;
  edge = length(way);
  vec2 along = edge == 0.0 ? vec2(1.0, 0.0) : way / edge;
  vec2 left = vec2(along.y, -along.x);
  cuts = vec4(
    dot(a_texture.xy, along), dot(a_texture.xy, left),
    dot(a_texture.zw, along), dot(a_texture.zw, left)
  );
  local = vec2(corner.x > 0.5 ? edge + reach : -reach, corner.y > 0.5 ? -reach : reach);
  return a + along * local.x + left * local.y;
}

void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 halfSize = 0.5 * a_rect.zw * u_scale;
  vec2 center = a_rect.xy * u_scale + u_offset + halfSize;
  float zoom = u_scale / u_pixelRatio;
  int form = int(a_form.x);

  vec4 values = a_form;
  float margin = 1.0;
  bool isVisible = true;
  if (form == 0) {
    values.y *= u_scale;
    margin = u_pixelRatio * min(1.0, zoom) * mix(5.0, 3.0 * FAR_SHADOW + 20.0, u_lift) + 1.0;
    margin += u_raised * (u_paperShadow.x + 1.5 * u_paperShadow.y) * values.y;
  } else if (form <= 3) {
    values.y *= u_scale;
    values.w *= u_scale;
    margin += 0.5 * values.y;
  } else if (form == 4) {
    margin = 0.0;
    isVisible = values.y * zoom >= SMALLEST_READABLE;
  } else if (form == 5) {
    isVisible = values.y * zoom < SMALLEST_READABLE || values.z == 0.0;
  } else if (form == 12) {
    values.y = a_opacity;
  } else if (form <= 7) {
    values.yz *= u_pixelRatio;
    margin += values.y + values.z;
  } else {
    values.yz *= u_scale;
    values.w = a_page;
  }

  v_cuts = vec4(0.0);
  vec2 turn = vec2(cos(a_turn), sin(a_turn));
  vec2 local;
  vec2 position;
  if (form >= 8 && form <= 11) {
    float edge;
    if (form == 11) position = ribbonCorner(corner, max(values.y, values.z) + 1.5, local, edge, v_cuts);
    else position = pieceCorner(form, corner, values.y, local, edge);
    // A line has no height, so its pattern takes that place.
    halfSize = vec2(edge, a_form.w);
  } else {
    local = (2.0 * corner - 1.0) * (halfSize + margin);
    position = center + vec2(turn.x * local.x - turn.y * local.y, turn.y * local.x + turn.x * local.y);
  }
  // Markers lie in the middle, bright ground behind them and dark ground in front. A picture is both.
  float depth = 0.0;
  if (u_part == 3) {
    float covering = a_fill.a * a_opacity;
    isVisible = form == 12 || covering >= LEAST_COVERING && (form <= 3 || form == 8 || form == 9);
    if (form != 12) depth = dot(a_fill.rgb, BRIGHTNESS) * covering > BRIGHT ? 0.9 : -0.9;
  }
  gl_Position = isVisible
    ? vec4(position / u_canvas * vec2(2.0, -2.0) + vec2(-1.0, 1.0), depth, 1.0)
    : vec4(2.0, 2.0, 2.0, 1.0);
  v_point = local;
  v_half = halfSize;
  v_form = values;
  // The margin around a picture shows nothing of it.
  vec2 share = form == 12 ? 0.5 + 0.5 * local / halfSize : corner;
  v_texture = vec3(a_texture.xy + share * a_texture.zw, a_page);
  v_fill = vec4(a_fill.rgb, 1.0) * a_fill.a * a_opacity;
  v_line = vec4(a_line.rgb, 1.0) * a_line.a * a_opacity;
  v_down = turn.yx;
}
`;
