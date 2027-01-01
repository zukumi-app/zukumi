import { DOT_SHARE, dashShare, patternNumber } from '../../dash-patterns.ts';
import { sheetLook } from '../paper-look.ts';
import { float } from '../shader-number.ts';

export const boardFragmentShader = `
const PAPER_RADIUS = ${float(sheetLook.radius)};
const PAPER_EDGE = ${float(sheetLook.edge)};
const SMALLEST_RAISED = ${float(sheetLook.smallestRaised)};
const TAU = 6.283185307;
const DASHED = ${float(dashShare.dashed / 2)};
const DASH_DOTTED = ${float(dashShare.dash_dotted / 2)};
const DOT = ${float(DOT_SHARE / 2)};

var<private> v: Piece;

fn over(top: vec4f, bottom: vec4f) -> vec4f {
  return top + bottom * (1.0 - top.a);
}

fn coverage(distance: f32) -> f32 {
  return clamp(0.5 - distance, 0.0, 1.0);
}

fn boxDistance(point: vec2f, halfSize: vec2f, radius: f32) -> f32 {
  let q = abs(point) - halfSize + radius;
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}

fn ellipseDistance(point: vec2f, radii: vec2f) -> f32 {
  let k = length(point / radii);
  let gradient = length(point / (radii * radii));
  if (gradient == 0.0) { return -min(radii.x, radii.y); }
  return k * (k - 1.0) / gradient;
}

fn diamondDistance(point: vec2f, halfSize: vec2f) -> f32 {
  let p = abs(point);
  let edge = vec2f(halfSize.x, -halfSize.y);
  let start = p - vec2f(0.0, halfSize.y);
  let nearest = start - edge * clamp(dot(start, edge) / dot(edge, edge), 0.0, 1.0);
  let side = p.x / halfSize.x + p.y / halfSize.y - 1.0;
  return length(nearest) * sign(side);
}

// Way along the outline from its first point, and the whole way round.
fn wayAlong(form: i32, point: vec2f, halfSize: vec2f) -> vec2f {
  if (form == 1) {
    let q = abs(point) - halfSize;
    let p = clamp(point, -halfSize, halfSize) + halfSize;
    let size = 2.0 * halfSize;
    let across = select(size.x + size.y + (size.x - p.x), p.x, point.y < 0.0);
    let upright = select(2.0 * size.x + size.y + (size.y - p.y), size.x + p.y, point.x > 0.0);
    return vec2f(select(upright, across, q.y > q.x), 2.0 * (size.x + size.y));
  }
  if (form == 3) {
    let edge = vec2f(halfSize.x, -halfSize.y);
    let share = clamp(dot(abs(point) - vec2f(0.0, halfSize.y), edge) / dot(edge, edge), 0.0, 1.0);
    let quarter = select(select(3.0, 2.0, point.y > 0.0), select(1.0, 0.0, point.y < 0.0), point.x > 0.0);
    let isAway = quarter == 0.0 || quarter == 2.0;
    return vec2f(quarter + select(1.0 - share, share, isAway), 4.0) * length(halfSize);
  }
  let flatness = (halfSize.x - halfSize.y) / (halfSize.x + halfSize.y);
  let h = flatness * flatness;
  let whole = 0.5 * TAU * (halfSize.x + halfSize.y) * (1.0 + 3.0 * h / (10.0 + sqrt(4.0 - 3.0 * h)));
  return vec2f(atan2(point.y / halfSize.y, point.x / halfSize.x) / TAU + 0.5, 1.0) * whole;
}

fn strokeCoverage(form: i32, point: vec2f, halfSize: vec2f, distance: f32, width: f32) -> f32 {
  let drawn = max(width, 1.0);
  let faint = min(width, 1.0);
  let across = abs(distance) - 0.5 * drawn;
  let style = i32(v.form.z);
  if (style == 0) { return coverage(across) * faint; }

  let way = wayAlong(form, point, halfSize);
  let unit = max(width, 2.0 * scene.view.z);
  let wanted = unit * select(2.5, 6.0, style == 1);
  let period = way.y / max(1.0, round(way.y / wanted));
  let along = abs(fract(way.x / period) - 0.5) * period;
  if (style == 1) { return min(coverage(across), coverage(along - 0.3 * period)) * faint; }
  return coverage(length(vec2f(along, distance)) - 0.5 * drawn) * faint;
}

// Integral of a bell curve, after Abramowitz and Stegun.
fn bell(x: vec4f) -> vec4f {
  let a = abs(x);
  let y = 1.0 + (0.278393 + (0.230389 + 0.078108 * (a * a)) * a) * a;
  let square = y * y;
  return sign(x) - sign(x) / (square * square);
}

fn boxShadow(point: vec2f, halfSize: vec2f, sigma: f32) -> f32 {
  let integral = 0.5 + 0.5 * bell(vec4f(point + halfSize, point - halfSize) * (0.7071 / sigma));
  return (integral.x - integral.z) * (integral.y - integral.w);
}

// How far the sheet stands off at its lower edge. The corners bend more than the middle.
fn standOff(across: f32) -> f32 {
  let back = 1.0 - across;
  return v.form.z * back * back + v.form.w * across * across;
}

// The place runs from 0 to 1 from the top left corner of the sheet.
fn paperLight(place: vec2f) -> f32 {
  let raised = pow(place.y, scene.paperLight.z);
  let hollow = 4.0 * place.y * (1.0 - place.y) * (1.0 - raised);
  let bent = mix(v.form.z, v.form.w, place.x);
  return 1.0 + bent * ((scene.paperLight.y - 1.0) * raised - (1.0 - scene.paperLight.x) * hollow);
}

fn softEdge(distance: f32, sigma: f32) -> f32 {
  return 0.5 - 0.5 * bell(vec4f(distance * 0.7071 / sigma)).x;
}

// Almost nothing where the sheet sticks. Below the raised corner the shadow is largest and softest.
fn raisedShadow(place: vec2f, radius: f32, unit: f32) -> vec4f {
  let look = scene.paperShadow;
  let height = standOff(place.x) * pow(place.y, scene.paperLight.z);
  let thrown = boxShadow(
    v.point - v.down * look.x * v.form.y * height,
    v.halfSize,
    mix(0.8 * unit, 0.5 * look.y * v.form.y, height)
  );
  let touch = softEdge(boxDistance(v.point - v.down * unit, v.halfSize, radius), unit);
  let strength = look.z * smoothstep(0.0, 0.7, place.y);
  return scene.shadowNear * max(touch * mix(0.3, 1.0, place.y), thrown * strength);
}

// Hides the steps between neighbouring colours. It depends on the pixel only, so it never moves.
// Rows count from below, as everywhere this pattern is drawn.
fn grain() -> f32 {
  let pixel = vec2f(v.position.x, scene.view.y - v.position.y);
  return fract(52.9829189 * fract(dot(pixel, vec2f(0.06711056, 0.00583715)))) - 0.5;
}

// In a hand the sheet is flat, but not while it only shows all of its text. On a small one nobody
// would see the difference.
fn isRaised() -> bool {
  return scene.paperLight.w > 0.5 && layer.lift < 0.5
    && 2.0 * v.halfSize.x >= SMALLEST_RAISED * scene.view.w;
}

fn placeOnSheet() -> vec2f {
  return clamp((v.point + v.halfSize) / (2.0 * v.halfSize), vec2f(0.0), vec2f(1.0));
}

fn sheetCoverage(radius: f32) -> f32 {
  let place = placeOnSheet();
  var rise = 0.0;
  if (isRaised()) {
    rise = scene.paperShadow.w * 2.0 * v.halfSize.y * standOff(place.x) * pow(place.y, scene.paperLight.z);
  }
  return coverage(boxDistance(v.point + vec2f(0.0, rise), v.halfSize, radius));
}

fn raisedPaper(radius: f32, unit: f32) -> vec4f {
  let place = placeOnSheet();
  let body = sheetCoverage(radius);
  let edge = coverage(v.point.y + v.halfSize.y - PAPER_EDGE * v.form.y);
  let lit = v.fill.rgb * paperLight(place) + grain() / 255.0 * v.fill.a;
  let sheet = vec4f(clamp(lit, vec3f(0.0), vec3f(v.fill.a)), v.fill.a);
  return over(over(scene.paperEdge * edge * v.fill.a, sheet) * body, raisedShadow(place, radius, unit) * v.fill.a);
}

fn sheetRadius() -> f32 {
  return min(PAPER_RADIUS * v.form.y, v.halfSize.x);
}

fn paper() -> vec4f {
  let lift = layer.lift;
  let unit = scene.view.w * min(1.0, scene.view.z / scene.view.w);
  let radius = sheetRadius();
  if (isRaised()) { return raisedPaper(radius, unit); }
  // So close to the sheet the round corners show in its shadow.
  let close = boxDistance(v.point - v.down * mix(1.0, 3.0, lift) * unit, v.halfSize, radius);
  var color = scene.shadowNear * softEdge(close, mix(1.0, 2.5, lift) * unit);
  if (lift > 0.0) {
    color = over(scene.shadowFar * boxShadow(v.point - v.down * 20.0 * unit, v.halfSize, 30.0 * unit) * lift, color);
    color = over(scene.shadowFar * boxShadow(v.point - v.down * 8.0 * unit, v.halfSize, 9.0 * unit) * lift, color);
  }
  let body = sheetCoverage(radius);
  let edge = coverage(v.point.y + v.halfSize.y - PAPER_EDGE * v.form.y);
  return over(over(scene.paperEdge * edge * v.fill.a, v.fill) * body, color * v.fill.a);
}

fn shapeDistance(form: i32) -> f32 {
  if (form == 1) { return boxDistance(v.point, v.halfSize, v.form.w); }
  if (form == 2) { return ellipseDistance(v.point, v.halfSize); }
  return diamondDistance(v.point, v.halfSize);
}

fn shape(form: i32) -> vec4f {
  let distance = shapeDistance(form);
  let color = v.fill * coverage(distance);
  if (v.form.y == 0.0) { return color; }
  let stroke = strokeCoverage(form, v.point, v.halfSize, distance, v.form.y);
  // Inside one object nothing shines through, not even where line and fill overlap.
  return v.line * stroke + color * (1.0 - stroke);
}

fn frame() -> vec4f {
  let width = v.form.y;
  let gap = v.form.z;
  let distance = boxDistance(v.point, v.halfSize, 0.0);
  let ring = coverage(abs(distance - gap - 0.5 * width) - 0.5 * width);
  let between = coverage(abs(distance - 0.5 * gap) - 0.5 * gap) * step(0.5, gap);
  let inside = v.fill * select(between, coverage(distance), v.form.w > 0.0);
  return over(v.line * ring, inside);
}

fn handle() -> vec4f {
  let distance = boxDistance(v.point, vec2f(0.5 * v.form.y), v.form.z);
  let rim = 0.75 * scene.view.w;
  return over(v.line * coverage(abs(distance + rim) - rim), v.fill * coverage(distance));
}

// How far a place lies outside of the dashes, given the distance to the middle of the next one.
fn besideDashes(pattern: i32, dash: f32, period: f32) -> f32 {
  if (pattern == ${String(patternNumber.dashed)}) { return dash - DASHED * period; }
  return min(dash - DASH_DOTTED * period, (0.5 - DOT) * period - dash);
}

// The half size holds the length of the edge and the pattern, the values hold width, period and phase.
fn pathPiece(form: i32) -> vec4f {
  if (form == 8) { return v.fill; }
  let width = v.form.y;
  let period = v.form.z;
  let way = clamp(v.point.x, 0.0, v.halfSize.x);
  let distance = length(vec2f(v.point.x - way, v.point.y));
  let drawn = max(width, 1.0);
  var stroke = 0.0;
  if (width != 0.0) { stroke = coverage(distance - 0.5 * drawn); }
  if (period > 0.0) {
    let dash = abs(fract(v.form.w + way / period) - 0.5) * period;
    let pattern = i32(v.halfSize.y);
    if (pattern == ${String(patternNumber.dotted)}) {
      stroke = coverage(length(vec2f(dash, distance)) - 0.5 * drawn);
    } else {
      stroke = min(stroke, coverage(besideDashes(pattern, dash, period)));
    }
  }
  stroke *= min(width, 1.0);
  var area = 0.0;
  if (form == 9) { area = coverage(select(distance, -distance, v.point.y < 0.0)); }
  return v.line * stroke + v.fill * area * (1.0 - stroke);
}

// The half size holds the length of the piece, the values hold half of the width at both ends.
fn ribbonCoverage() -> f32 {
  // Neighbouring pieces meet at a line between them, so that no soft edge is drawn twice. They
  // overlap by a hair, or rounding could leave a gap.
  let before = dot(v.point, v.cuts.xy);
  let after = dot(v.point - vec2f(v.halfSize.x, 0.0), v.cuts.zw);
  if (before < -0.02 || after > 0.02) { discard; }
  let way = clamp(v.point.x, 0.0, v.halfSize.x);
  var reach = v.form.y;
  if (v.halfSize.x != 0.0) { reach = mix(v.form.y, v.form.z, way / v.halfSize.x); }
  let distance = length(vec2f(v.point.x - way, v.point.y)) - max(reach, 0.5);
  return coverage(distance) * min(2.0 * reach, 1.0);
}

fn ribbon() -> vec4f {
  return v.fill * ribbonCoverage();
}

// Until the picture has arrived its place is a plain area.
fn picture(across: vec2f, down: vec2f) -> vec4f {
  var color = v.fill;
  if (hasPicture > 0.5) {
    color = textureSampleGrad(photo, softly, v.texture.xy, across, down) * v.form.y;
  }
  return color * coverage(boxDistance(v.point, v.halfSize, 0.0));
}

fn isGround(form: i32) -> bool {
  if (form == 0) { return sheetCoverage(sheetRadius()) > 0.5; }
  if (form <= 3) { return shape(form).a > 0.5 * v.fill.a; }
  return form == 12 || pathPiece(form).a > 0.5 * v.fill.a;
}

@fragment fn boardFragment(piece: Piece) -> @location(0) vec4f {
  v = piece;
  // Only known before the first branch.
  let across = dpdx(piece.texture.xy);
  let down = dpdy(piece.texture.xy);
  let form = i32(v.form.x);
  if (form == 0) { return paper(); }
  if (form <= 3) { return shape(form); }
  if (form == 4) {
    return textureSampleLevel(letters, softly, v.texture.xy, i32(round(v.texture.z)), 0.0);
  }
  if (form == 5) {
    return v.fill * coverage(boxDistance(v.point, v.halfSize, min(v.halfSize.x, v.halfSize.y)));
  }
  if (form == 6) { return frame(); }
  if (form == 7) { return handle(); }
  if (form == 11) { return ribbon(); }
  if (form == 12) { return picture(across, down); }
  return pathPiece(form);
}

@fragment fn groundFragment(piece: Piece) -> @location(0) vec4f {
  v = piece;
  if (!isGround(i32(v.form.x))) { discard; }
  return vec4f(0.0);
}

@fragment fn darkenFragment(piece: Piece) -> @location(0) vec4f {
  v = piece;
  return vec4f(mix(vec3f(1.0), v.line.rgb, ribbonCoverage()), 1.0);
}

@fragment fn shineFragment(piece: Piece) -> @location(0) vec4f {
  v = piece;
  return vec4f(v.fill.rgb * ribbonCoverage() * scene.marker.x, 1.0);
}
`;
