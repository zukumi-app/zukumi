import type { Id, Point, Rect } from '@zukumi/model';
import { clamp } from '../geometry.ts';
import { type Curl, curlOf } from '../kinds/curl.ts';
import type { DrawItem, Matrix, PathCommand } from '../kinds/draw-item.ts';
import { paperLook, sheetLook } from '../render/paper-look.ts';
import { heightAt, lightAt } from '../render/paper-light.ts';
import { range } from '../range.ts';

type Sheet = Extract<DrawItem, { type: 'paper' }>;

/** A note whose lower corners stand off the board, for outputs without the shader. */
export interface RaisedSheet {
  readonly outline: readonly PathCommand[];
  /** Factors on the colour of the paper, from the upper to the lower edge. */
  readonly light: readonly { readonly at: number; readonly factor: number }[];
  readonly shadow: SheetShadow;
  /** The same shadow as a shape that still has to be blurred by this distance. */
  readonly thrown: readonly PathCommand[];
  readonly softness: number;
}

export interface SheetShadow {
  readonly rect: Rect;
  readonly columns: number;
  readonly rows: number;
  /** Row by row, as multiples of the colour of the shadow. */
  readonly strengths: Float32Array;
}

const LIGHT_STEPS = 8;
/** Units of the sheet for each value of the shadow. It is soft, so nobody sees them. */
const SHADOW_STEP = 2;
const SETTLING_ROUNDS = 4;

export function raisedSheet(object: Id, matrix: Matrix, sheet: Sheet): RaisedSheet {
  const curl = curlOf(object);
  const down = { x: matrix[1], y: matrix[3] };
  return {
    outline: outlineOf(sheet, curl),
    light: range(LIGHT_STEPS).map((step) => {
      const at = step / (LIGHT_STEPS - 1);
      return { at, factor: lightAt(curl, 0.5, at, paperLook) };
    }),
    shadow: shadowOf(sheet, curl, down),
    thrown: thrownBy(sheet, curl, down),
    softness: (paperLook.shadowSoftness * sheet.scale * (curl.left + curl.right)) / 6,
  };
}

/** One curve through both ends and the middle of the lower edge. */
function outlineOf({ width, height, scale }: Sheet, curl: Curl): PathCommand[] {
  const radius = Math.min(sheetLook.radius * scale, width / 2);
  const endAt = (across: number): number => height * raisedEnd(curl, across);
  const [left, middle, right] = [endAt(0), endAt(0.5), endAt(1)];
  const control = 2 * middle - (left + right) / 2;
  const bottomAt = (across: number): number =>
    (1 - across) ** 2 * left + 2 * across * (1 - across) * control + across ** 2 * right;
  return [
    ['M', radius, 0],
    ['L', width - radius, 0],
    ['Q', width, 0, width, radius],
    ['L', width, right - radius],
    ['Q', width, right, width - radius, bottomAt(1 - radius / width)],
    ['Q', width / 2, control, radius, bottomAt(radius / width)],
    ['Q', 0, left, 0, left - radius],
    ['L', 0, radius],
    ['Q', 0, 0, radius, 0],
    ['Z'],
  ];
}

/**
 * Where the lower edge comes to lie, as a share of the height. The higher a place, the less it bends,
 * so the edge settles a little below where it would go at first.
 */
function raisedEnd(curl: Curl, across: number): number {
  let along = 1;
  for (let round = 0; round < SETTLING_ROUNDS; round += 1) {
    along = 1 - paperLook.rise * heightAt(curl, across, along, paperLook);
  }
  return along;
}

/** From where the sheet sticks to its lower corners, which throw their shadow furthest. */
function thrownBy({ width, height, scale }: Sheet, curl: Curl, down: Point): PathCommand[] {
  const cornerAt = (across: number): readonly [number, number] => {
    const reach = paperLook.shadowReach * scale * heightAt(curl, across, 1, paperLook);
    return [across * width + down.x * reach, height + down.y * reach];
  };
  const inset = sheetLook.radius * scale;
  return [
    ['M', inset, height / 2],
    ['L', width - inset, height / 2],
    ['L', ...cornerAt(1)],
    ['Q', width / 2, height, ...cornerAt(0)],
    ['Z'],
  ];
}

/** Below the raised corners it is largest and softest. It falls down however the sheet is turned. */
function shadowOf({ width, height, scale }: Sheet, curl: Curl, down: Point): SheetShadow {
  const { shadowReach, shadowSoftness, shadowStrength } = paperLook;
  const margin = (shadowReach + 1.5 * shadowSoftness) * scale;
  const step = SHADOW_STEP * scale;
  const rect = {
    x: -margin,
    y: -margin,
    width: width + 2 * margin,
    height: height + 2 * margin,
  };
  const [columns, rows] = [Math.ceil(rect.width / step), Math.ceil(rect.height / step)];
  const strengths = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row += 1) {
    const y = rect.y + ((row + 0.5) / rows) * rect.height;
    const along = clamp(y / height, 0, 1);
    for (let column = 0; column < columns; column += 1) {
      const x = rect.x + ((column + 0.5) / columns) * rect.width;
      const raised = heightAt(curl, clamp(x / width, 0, 1), along, paperLook);
      const reach = shadowReach * scale * raised;
      const softness = 0.8 + (0.5 * shadowSoftness * scale - 0.8) * raised;
      const covered =
        covering(x - down.x * reach, width, softness) *
        covering(y - down.y * reach, height, softness);
      strengths[row * columns + column] = covered * shadowStrength * smoothStep(along / 0.7);
    }
  }
  return { rect, columns, rows, strengths };
}

/** How much of a soft shadow of this length falls on a place. */
function covering(place: number, length: number, softness: number): number {
  const ease = Math.SQRT1_2 / softness;
  return 0.5 * (bell(place * ease) - bell((place - length) * ease));
}

/** Integral of a bell curve, after Abramowitz and Stegun. */
function bell(x: number): number {
  const a = Math.abs(x);
  const y = 1 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
  return Math.sign(x) * (1 - 1 / y ** 4);
}

function smoothStep(value: number): number {
  const share = clamp(value, 0, 1);
  return share * share * (3 - 2 * share);
}
