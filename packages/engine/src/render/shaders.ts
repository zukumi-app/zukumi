import { DOT_SHARE, dashShare, patternNumber } from '../dash-patterns.ts';
import { sheetLook } from './paper-look.ts';
import { float } from './shader-number.ts';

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
// 1 while markers darken, 2 while they shine, 3 while only the ground below them counts. Otherwise 0.
uniform highp int u_part;
uniform float u_shine;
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
const float DASHED = ${float(dashShare.dashed / 2)};
const float DASH_DOTTED = ${float(dashShare.dash_dotted / 2)};
const float DOT = ${float(DOT_SHARE / 2)};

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

// In a hand the sheet is flat, but not while it only shows all of its text. On a small one nobody
// would see the difference.
bool isRaised() {
  return u_raised > 0.5 && u_lift < 0.5 && 2.0 * v_half.x >= SMALLEST_RAISED * u_pixelRatio;
}

vec2 placeOnSheet() {
  return clamp((v_point + v_half) / (2.0 * v_half), 0.0, 1.0);
}

float sheetCoverage(float radius) {
  vec2 place = placeOnSheet();
  float rise = isRaised()
    ? u_paperRise * 2.0 * v_half.y * standOff(place.x) * pow(place.y, u_paperLight.z)
    : 0.0;
  return coverage(boxDistance(v_point + vec2(0.0, rise), v_half, radius));
}

vec4 raisedPaper(float radius, float unit) {
  vec2 place = placeOnSheet();
  float body = sheetCoverage(radius);
  float edge = coverage(v_point.y + v_half.y - PAPER_EDGE * v_form.y);
  vec3 lit = v_fill.rgb * paperLight(place) + grain() / 255.0 * v_fill.a;
  vec4 sheet = vec4(clamp(lit, 0.0, v_fill.a), v_fill.a);
  return over(over(u_paperEdge * edge * v_fill.a, sheet) * body, raisedShadow(place, radius, unit) * v_fill.a);
}

float sheetRadius() {
  return min(PAPER_RADIUS * v_form.y, v_half.x);
}

vec4 paper() {
  float unit = u_pixelRatio * min(1.0, u_scale / u_pixelRatio);
  float radius = sheetRadius();
  if (isRaised()) return raisedPaper(radius, unit);
  // So close to the sheet the round corners show in its shadow.
  float close = boxDistance(v_point - v_down * mix(1.0, 3.0, u_lift) * unit, v_half, radius);
  vec4 color = u_shadowNear * (0.5 - 0.5 * bell(vec4(close * 0.7071 / (mix(1.0, 2.5, u_lift) * unit))).x);
  if (u_lift > 0.0) {
    color = over(u_shadowFar * boxShadow(v_point - v_down * 20.0 * unit, v_half, 30.0 * unit) * u_lift, color);
    color = over(u_shadowFar * boxShadow(v_point - v_down * 8.0 * unit, v_half, 9.0 * unit) * u_lift, color);
  }
  float body = sheetCoverage(radius);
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

// How far a place lies outside of the dashes, given the distance to the middle of the next one.
float besideDashes(int pattern, float dash, float period) {
  if (pattern == ${String(patternNumber.dashed)}) return dash - DASHED * period;
  return min(dash - DASH_DOTTED * period, (0.5 - DOT) * period - dash);
}

// The half size holds the length of the edge and the pattern, the values hold width, period and phase.
vec4 pathPiece(int form) {
  if (form == 8) return v_fill;
  float width = v_form.y;
  float period = v_form.z;
  float way = clamp(v_point.x, 0.0, v_half.x);
  float distance = length(vec2(v_point.x - way, v_point.y));
  float drawn = max(width, 1.0);
  float stroke = width == 0.0 ? 0.0 : coverage(distance - 0.5 * drawn);
  if (period > 0.0) {
    float dash = abs(fract(v_form.w + way / period) - 0.5) * period;
    int pattern = int(v_half.y);
    stroke = pattern == ${String(patternNumber.dotted)}
      ? coverage(length(vec2(dash, distance)) - 0.5 * drawn)
      : min(stroke, coverage(besideDashes(pattern, dash, period)));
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
    ? vec4(mix(vec3(1.0), v_line.rgb, covered), 1.0)
    : vec4(v_fill.rgb * covered * u_shine, 1.0);
}

// Until the picture has arrived its place is a plain area.
vec4 picture() {
  vec4 color = u_hasPicture ? texture(u_picture, v_texture.xy) * v_form.y : v_fill;
  return color * coverage(boxDistance(v_point, v_half, 0.0));
}

bool isGround(int form) {
  if (form == 0) return sheetCoverage(sheetRadius()) > 0.5;
  if (form <= 3) return shape(form).a > 0.5 * v_fill.a;
  return form == 12 || pathPiece(form).a > 0.5 * v_fill.a;
}

void main() {
  int form = int(v_form.x);
  if (u_part == 3) {
    if (!isGround(form)) discard;
    o_color = vec4(0.0);
  } else if (form == 0) o_color = paper();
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
