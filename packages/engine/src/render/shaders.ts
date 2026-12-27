import { sheetLook } from './paper-look.ts';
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
    halfSize = vec2(edge, 0.0);
  } else {
    local = (2.0 * corner - 1.0) * (halfSize + margin);
    position = center + vec2(turn.x * local.x - turn.y * local.y, turn.y * local.x + turn.x * local.y);
  }
  gl_Position = isVisible
    ? vec4(position / u_canvas * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0)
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

export const boardFragmentShader = `#version 300 es
precision highp float;
precision highp sampler2DArray;

in vec2 v_point;
flat in vec2 v_half;
flat in vec4 v_form;
in vec3 v_texture;
flat in vec4 v_fill;
flat in vec4 v_line;
// Shadows fall down on the screen, however the sheet is turned.
flat in vec2 v_down;
flat in vec4 v_cuts;

uniform sampler2DArray u_text;
uniform sampler2D u_picture;
uniform bool u_hasPicture;
uniform float u_scale;
uniform float u_pixelRatio;
uniform float u_lift;
uniform vec4 u_shadowNear;
uniform vec4 u_shadowFar;
uniform vec4 u_paperEdge;
// For markers: 1 while they darken, 2 while they shine. 0 for everything else.
uniform int u_part;
uniform float u_strength;
uniform float u_raised;
// Darkest, lightest and bend.
uniform vec3 u_paperLight;
// Reach, softness and strength.
uniform vec3 u_paperShadow;
uniform float u_paperRise;

out vec4 o_color;

const float PAPER_RADIUS = ${float(sheetLook.radius)};
const float PAPER_EDGE = ${float(sheetLook.edge)};
const float SMALLEST_RAISED = ${float(sheetLook.smallestRaised)};
const float TAU = 6.283185307;

vec4 over(vec4 top, vec4 bottom) {
  return top + bottom * (1.0 - top.a);
}

float coverage(float distance) {
  return clamp(0.5 - distance, 0.0, 1.0);
}

float boxDistance(vec2 point, vec2 halfSize, float radius) {
  vec2 q = abs(point) - halfSize + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

float ellipseDistance(vec2 point, vec2 radii) {
  float k = length(point / radii);
  float gradient = length(point / (radii * radii));
  return gradient == 0.0 ? -min(radii.x, radii.y) : k * (k - 1.0) / gradient;
}

float diamondDistance(vec2 point, vec2 halfSize) {
  vec2 p = abs(point);
  vec2 edge = vec2(halfSize.x, -halfSize.y);
  vec2 from = p - vec2(0.0, halfSize.y);
  vec2 nearest = from - edge * clamp(dot(from, edge) / dot(edge, edge), 0.0, 1.0);
  float side = p.x / halfSize.x + p.y / halfSize.y - 1.0;
  return length(nearest) * sign(side);
}

// Way along the outline from its first point, and the whole way round.
vec2 wayAlong(int form, vec2 point, vec2 halfSize) {
  if (form == 1) {
    vec2 q = abs(point) - halfSize;
    vec2 p = clamp(point, -halfSize, halfSize) + halfSize;
    vec2 size = 2.0 * halfSize;
    float way = q.y > q.x
      ? (point.y < 0.0 ? p.x : size.x + size.y + (size.x - p.x))
      : (point.x > 0.0 ? size.x + p.y : 2.0 * size.x + size.y + (size.y - p.y));
    return vec2(way, 2.0 * (size.x + size.y));
  }
  if (form == 3) {
    vec2 edge = vec2(halfSize.x, -halfSize.y);
    float share = clamp(dot(abs(point) - vec2(0.0, halfSize.y), edge) / dot(edge, edge), 0.0, 1.0);
    float quarter = point.x > 0.0 ? (point.y < 0.0 ? 0.0 : 1.0) : (point.y > 0.0 ? 2.0 : 3.0);
    bool isAway = quarter == 0.0 || quarter == 2.0;
    return vec2(quarter + (isAway ? share : 1.0 - share), 4.0) * length(halfSize);
  }
  float h = pow((halfSize.x - halfSize.y) / (halfSize.x + halfSize.y), 2.0);
  float round = 0.5 * TAU * (halfSize.x + halfSize.y) * (1.0 + 3.0 * h / (10.0 + sqrt(4.0 - 3.0 * h)));
  return vec2(atan(point.y / halfSize.y, point.x / halfSize.x) / TAU + 0.5, 1.0) * round;
}

float strokeCoverage(int form, vec2 point, vec2 halfSize, float distance, float width) {
  float drawn = max(width, 1.0);
  float faint = min(width, 1.0);
  float across = abs(distance) - 0.5 * drawn;
  int style = int(v_form.z);
  if (style == 0) return coverage(across) * faint;

  vec2 way = wayAlong(form, point, halfSize);
  float unit = max(width, 2.0 * u_scale);
  float wanted = unit * (style == 1 ? 6.0 : 2.5);
  float period = way.y / max(1.0, round(way.y / wanted));
  float along = (abs(fract(way.x / period) - 0.5)) * period;
  if (style == 1) return min(coverage(across), coverage(along - 0.3 * period)) * faint;
  return coverage(length(vec2(along, distance)) - 0.5 * drawn) * faint;
}

// Integral of a bell curve, after Abramowitz and Stegun.
vec4 bell(vec4 x) {
  vec4 a = abs(x);
  vec4 y = 1.0 + (0.278393 + (0.230389 + 0.078108 * (a * a)) * a) * a;
  y *= y;
  return sign(x) - sign(x) / (y * y);
}

float boxShadow(vec2 point, vec2 halfSize, float sigma) {
  vec4 integral = 0.5 + 0.5 * bell(vec4(point + halfSize, point - halfSize) * (0.7071 / sigma));
  return (integral.x - integral.z) * (integral.y - integral.w);
}

// How far the sheet stands off at its lower edge. The corners bend more than the middle.
float standOff(float across) {
  float back = 1.0 - across;
  return v_form.z * back * back + v_form.w * across * across;
}

// Darkest, lightest and bend. The place runs from 0 to 1 from the top left corner of the sheet.
float paperLight(vec2 place) {
  float raised = pow(place.y, u_paperLight.z);
  float hollow = 4.0 * place.y * (1.0 - place.y) * (1.0 - raised);
  float bent = mix(v_form.z, v_form.w, place.x);
  return 1.0 + bent * ((u_paperLight.y - 1.0) * raised - (1.0 - u_paperLight.x) * hollow);
}

float softEdge(float distance, float sigma) {
  return 0.5 - 0.5 * bell(vec4(distance * 0.7071 / sigma)).x;
}

// Almost nothing where the sheet sticks. Below the raised corner the shadow is largest and softest.
vec4 raisedShadow(vec2 place, float radius, float unit) {
  float height = standOff(place.x) * pow(place.y, u_paperLight.z);
  float thrown = boxShadow(
    v_point - v_down * u_paperShadow.x * v_form.y * height,
    v_half,
    mix(0.8 * unit, 0.5 * u_paperShadow.y * v_form.y, height)
  );
  float touch = softEdge(boxDistance(v_point - v_down * unit, v_half, radius), unit);
  float strength = u_paperShadow.z * smoothstep(0.0, 0.7, place.y);
  return u_shadowNear * max(touch * mix(0.3, 1.0, place.y), thrown * strength);
}

// Hides the steps between neighbouring colours. It depends on the pixel only, so it never moves.
float grain() {
  return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
}

vec4 raisedPaper(float radius, float unit) {
  vec2 place = clamp((v_point + v_half) / (2.0 * v_half), 0.0, 1.0);
  float rise = u_paperRise * 2.0 * v_half.y * standOff(place.x) * pow(place.y, u_paperLight.z);
  float body = coverage(boxDistance(v_point + vec2(0.0, rise), v_half, radius));
  float edge = coverage(v_point.y + v_half.y - PAPER_EDGE * v_form.y);
  vec3 lit = v_fill.rgb * paperLight(place) + grain() / 255.0 * v_fill.a;
  vec4 sheet = vec4(clamp(lit, 0.0, v_fill.a), v_fill.a);
  return over(over(u_paperEdge * edge * v_fill.a, sheet) * body, raisedShadow(place, radius, unit) * v_fill.a);
}

vec4 paper() {
  float unit = u_pixelRatio * min(1.0, u_scale / u_pixelRatio);
  float radius = min(PAPER_RADIUS * v_form.y, v_half.x);
  // In the hand the sheet is flat. On a small one nobody would see the difference.
  bool isLarge = 2.0 * v_half.x >= SMALLEST_RAISED * u_pixelRatio;
  if (u_raised > 0.5 && u_lift == 0.0 && isLarge) return raisedPaper(radius, unit);
  // So close to the sheet the round corners show in its shadow.
  float close = boxDistance(v_point - v_down * mix(1.0, 3.0, u_lift) * unit, v_half, radius);
  vec4 color = u_shadowNear * (0.5 - 0.5 * bell(vec4(close * 0.7071 / (mix(1.0, 2.5, u_lift) * unit))).x);
  if (u_lift > 0.0) {
    color = over(u_shadowFar * boxShadow(v_point - v_down * 20.0 * unit, v_half, 30.0 * unit) * u_lift, color);
    color = over(u_shadowFar * boxShadow(v_point - v_down * 8.0 * unit, v_half, 9.0 * unit) * u_lift, color);
  }
  float body = coverage(boxDistance(v_point, v_half, radius));
  float edge = coverage(v_point.y + v_half.y - PAPER_EDGE * v_form.y);
  return over(over(u_paperEdge * edge * v_fill.a, v_fill) * body, color * v_fill.a);
}

vec4 shape(int form) {
  float distance = form == 1
    ? boxDistance(v_point, v_half, v_form.w)
    : form == 2 ? ellipseDistance(v_point, v_half) : diamondDistance(v_point, v_half);
  vec4 color = v_fill * coverage(distance);
  if (v_form.y == 0.0) return color;
  float stroke = strokeCoverage(form, v_point, v_half, distance, v_form.y);
  // Inside one object nothing shines through, not even where line and fill overlap.
  return v_line * stroke + color * (1.0 - stroke);
}

vec4 frame() {
  float width = v_form.y;
  float gap = v_form.z;
  float distance = boxDistance(v_point, v_half, 0.0);
  float ring = coverage(abs(distance - gap - 0.5 * width) - 0.5 * width);
  float between = coverage(abs(distance - 0.5 * gap) - 0.5 * gap) * step(0.5, gap);
  vec4 inside = v_form.w > 0.0 ? v_fill * coverage(distance) : v_fill * between;
  return over(v_line * ring, inside);
}

vec4 handle() {
  float distance = boxDistance(v_point, vec2(0.5 * v_form.y), v_form.z);
  return over(v_line * coverage(abs(distance + 0.75 * u_pixelRatio) - 0.75 * u_pixelRatio), v_fill * coverage(distance));
}

// The half size holds the length of the edge, the values hold width, period and phase.
vec4 pathPiece(int form) {
  if (form == 8) return v_fill;
  float width = v_form.y;
  float period = abs(v_form.z);
  float way = clamp(v_point.x, 0.0, v_half.x);
  float distance = length(vec2(v_point.x - way, v_point.y));
  float drawn = max(width, 1.0);
  float stroke = width == 0.0 ? 0.0 : coverage(distance - 0.5 * drawn);
  if (period > 0.0) {
    float dash = abs(fract(v_form.w + way / period) - 0.5) * period;
    stroke = v_form.z > 0.0
      ? min(stroke, coverage(dash - 0.3 * period))
      : coverage(length(vec2(dash, distance)) - 0.5 * drawn);
  }
  stroke *= min(width, 1.0);
  float area = form == 9 ? coverage(v_point.y < 0.0 ? -distance : distance) : 0.0;
  return v_line * stroke + v_fill * area * (1.0 - stroke);
}

// The half size holds the length of the piece, the values hold half of the width at both ends.
vec4 ribbon() {
  // Neighbouring pieces meet at a line between them, so that no soft edge is drawn twice. They
  // overlap by a hair, or rounding could leave a gap.
  float before = dot(v_point, v_cuts.xy);
  float after = dot(v_point - vec2(v_half.x, 0.0), v_cuts.zw);
  if (before < -0.02 || after > 0.02) discard;
  float way = clamp(v_point.x, 0.0, v_half.x);
  float reach = v_half.x == 0.0 ? v_form.y : mix(v_form.y, v_form.z, way / v_half.x);
  float distance = length(vec2(v_point.x - way, v_point.y)) - max(reach, 0.5);
  float covered = coverage(distance) * min(2.0 * reach, 1.0);
  if (u_part == 0) return v_fill * covered;
  return u_part == 1
    ? vec4(mix(vec3(1.0), v_fill.rgb, covered * u_strength), 1.0)
    : vec4(v_fill.rgb * covered * u_strength, 1.0);
}

// Until the picture has arrived its place is a plain area.
vec4 picture() {
  vec4 color = u_hasPicture ? texture(u_picture, v_texture.xy) * v_form.y : v_fill;
  return color * coverage(boxDistance(v_point, v_half, 0.0));
}

void main() {
  int form = int(v_form.x);
  if (form == 0) o_color = paper();
  else if (form <= 3) o_color = shape(form);
  else if (form == 4) o_color = texture(u_text, v_texture);
  else if (form == 5) o_color = v_fill * coverage(boxDistance(v_point, v_half, min(v_half.x, v_half.y)));
  else if (form == 6) o_color = frame();
  else if (form == 7) o_color = handle();
  else if (form == 11) o_color = ribbon();
  else if (form == 12) o_color = picture();
  else o_color = pathPiece(form);
}
`;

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

/** The shading language tells whole numbers and others apart by the point. */
function float(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}
