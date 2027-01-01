import { BRIGHT, brightness, LEAST_COVERING } from '../marker-look.ts';
import { sheetLook } from '../paper-look.ts';
import { float } from '../shader-number.ts';
import { SMALLEST_READABLE } from '../text-atlas.ts';

/** Names and order match the fields of an instance, numbers match its forms. */
export const boardVertexShader = `
struct Instance {
  @location(0) rect: vec4f,
  @location(1) form: vec4f,
  @location(2) texture: vec4f,
  @location(3) page: f32,
  @location(4) opacity: f32,
  @location(5) turn: f32,
  @location(6) fill: vec4f,
  @location(7) line: vec4f,
}

struct Piece {
  @builtin(position) position: vec4f,
  @location(0) point: vec2f,
  @location(1) @interpolate(flat, either) halfSize: vec2f,
  @location(2) @interpolate(flat, either) form: vec4f,
  @location(3) texture: vec3f,
  @location(4) @interpolate(flat, either) fill: vec4f,
  @location(5) @interpolate(flat, either) line: vec4f,
  // Shadows fall down on the screen, however the sheet is turned.
  @location(6) @interpolate(flat, either) down: vec2f,
  // Directions of the lines at which a piece of a ribbon ends, zero for a round end.
  @location(7) @interpolate(flat, either) cuts: vec4f,
}

const SMALLEST_READABLE = ${float(SMALLEST_READABLE)};
const FAR_SHADOW = ${float(sheetLook.farShadow)};
const BRIGHT = ${float(BRIGHT)};
const LEAST_COVERING = ${float(LEAST_COVERING)};
const BRIGHTNESS = vec3f(${float(brightness.red)}, ${float(brightness.green)}, ${float(brightness.blue)});
const NOWHERE = vec4f(2.0, 2.0, 2.0, 1.0);

struct Corner {
  position: vec2f,
  // Along and to the left of the edge.
  local: vec2f,
  edge: f32,
  cuts: vec4f,
}

// Corners of a triangle, a rim or a line.
fn pieceCorner(instance: Instance, form: i32, corner: vec2f, width: f32) -> Corner {
  let scale = scene.view.z;
  let a = instance.rect.xy * scale + layer.offset;
  let b = instance.rect.zw * scale + layer.offset;
  let isEnd = corner.x > 0.5;
  let at = select(a, b, isEnd);
  var result: Corner;
  if (form == 8) {
    result.position = select(at, instance.texture.xy * scale + layer.offset, corner.y > 0.5);
    return result;
  }

  result.edge = length(b - a);
  let along = (b - a) / result.edge;
  let left = vec2f(along.y, -along.x);
  let reach = 0.5 * select(max(width, 1.0), 0.0, width == 0.0) + 1.0;
  let other = select(instance.texture.xy, instance.texture.zw, isEnd);
  if (form == 9) {
    let inside = other * scale + layer.offset;
    let outwards = at - inside;
    result.position = select(at + outwards * reach / dot(outwards, left), inside, corner.y > 0.5);
  } else {
    let side = select(1.0, -1.0, corner.y > 0.5);
    let roundEnd = side * left + select(-along, along, isEnd);
    result.position = at + select(side * other, roundEnd, all(other == vec2f(0.0))) * reach;
  }
  result.local = vec2f(dot(result.position - a, along), dot(result.position - a, left));
  return result;
}

// Room for a piece of a ribbon with its round ends. A single dot has no direction of its own.
fn ribbonCorner(instance: Instance, corner: vec2f, reach: f32) -> Corner {
  let scale = scene.view.z;
  let a = instance.rect.xy * scale + layer.offset;
  let way = instance.rect.zw * scale + layer.offset - a;
  let edge = length(way);
  var along = vec2f(1.0, 0.0);
  if (edge != 0.0) { along = way / edge; }
  let left = vec2f(along.y, -along.x);
  var result: Corner;
  result.edge = edge;
  result.cuts = vec4f(
    dot(instance.texture.xy, along), dot(instance.texture.xy, left),
    dot(instance.texture.zw, along), dot(instance.texture.zw, left)
  );
  result.local = vec2f(
    select(-reach, edge + reach, corner.x > 0.5),
    select(reach, -reach, corner.y > 0.5)
  );
  result.position = a + along * result.local.x + left * result.local.y;
  return result;
}

fn pieceOf(index: u32, instance: Instance) -> Piece {
  let scale = scene.view.z;
  let pixelRatio = scene.view.w;
  let corner = vec2f(f32(index & 1u), f32(index >> 1u));
  var halfSize = 0.5 * instance.rect.zw * scale;
  let center = instance.rect.xy * scale + layer.offset + halfSize;
  let zoom = scale / pixelRatio;
  let form = i32(instance.form.x);

  var values = instance.form;
  var margin = 1.0;
  var isVisible = true;
  if (form == 0) {
    values.y *= scale;
    margin = pixelRatio * min(1.0, zoom) * mix(5.0, 3.0 * FAR_SHADOW + 20.0, layer.lift) + 1.0;
    margin += scene.paperLight.w * (scene.paperShadow.x + 1.5 * scene.paperShadow.y) * values.y;
  } else if (form <= 3) {
    values.y *= scale;
    values.w *= scale;
    margin += 0.5 * values.y;
  } else if (form == 4) {
    margin = 0.0;
    isVisible = values.y * zoom >= SMALLEST_READABLE;
  } else if (form == 5) {
    isVisible = values.y * zoom < SMALLEST_READABLE || values.z == 0.0;
  } else if (form == 12) {
    values.y = instance.opacity;
  } else if (form <= 7) {
    values.y *= pixelRatio;
    values.z *= pixelRatio;
    margin += values.y + values.z;
  } else {
    values.y *= scale;
    values.z *= scale;
    values.w = instance.page;
  }

  let turn = vec2f(cos(instance.turn), sin(instance.turn));
  var place: Corner;
  if (form == 11) {
    place = ribbonCorner(instance, corner, max(values.y, values.z) + 1.5);
    halfSize = vec2f(place.edge, 0.0);
  } else if (form >= 8 && form <= 10) {
    place = pieceCorner(instance, form, corner, values.y);
    // A line has no height, so its pattern takes that place.
    halfSize = vec2f(place.edge, instance.form.w);
  } else {
    let local = (2.0 * corner - 1.0) * (halfSize + margin);
    place.local = local;
    place.position = center
      + vec2f(turn.x * local.x - turn.y * local.y, turn.y * local.x + turn.x * local.y);
  }

  var piece: Piece;
  piece.position = NOWHERE;
  if (isVisible) {
    // Markers lie in the middle, bright ground behind them and dark ground in front.
    let shown = place.position / scene.view.xy * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0);
    piece.position = vec4f(shown, 0.5, 1.0);
  }
  piece.point = place.local;
  piece.halfSize = halfSize;
  piece.form = values;
  // The margin around a picture shows nothing of it.
  var share = corner;
  if (form == 12) { share = 0.5 + 0.5 * place.local / halfSize; }
  piece.texture = vec3f(instance.texture.xy + share * instance.texture.zw, instance.page);
  piece.fill = vec4f(instance.fill.rgb, 1.0) * instance.fill.a * instance.opacity;
  piece.line = vec4f(instance.line.rgb, 1.0) * instance.line.a * instance.opacity;
  piece.down = turn.yx;
  piece.cuts = place.cuts;
  return piece;
}

@vertex fn boardVertex(@builtin(vertex_index) index: u32, instance: Instance) -> Piece {
  return pieceOf(index, instance);
}

// Leaves behind for each pixel whether the ground is bright. A picture is both.
@vertex fn groundVertex(@builtin(vertex_index) index: u32, instance: Instance) -> Piece {
  var piece = pieceOf(index, instance);
  let form = i32(instance.form.x);
  if (form == 12) { return piece; }
  let covering = instance.fill.a * instance.opacity;
  if (covering < LEAST_COVERING || !(form <= 3 || form == 8 || form == 9)) {
    piece.position = NOWHERE;
    return piece;
  }
  piece.position.z = select(0.05, 0.95, dot(instance.fill.rgb, BRIGHTNESS) * covering > BRIGHT);
  return piece;
}
`;
