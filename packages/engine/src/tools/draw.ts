import { encodeStroke, type Point } from '@zukumi/model';
import type { ObjectTemplate } from '../contract.ts';
import { closestTo, placesInSteps } from '../geometry.ts';
import { StrokeDrawing, type StrokePoint } from '../strokes/drawing.ts';
import { pan } from './navigate.ts';
import {
  type Begin,
  continueWith,
  finish,
  type Gesture,
  type PointerInput,
  type ToolContext,
} from './tool.ts';

type StrokeTemplate = ObjectTemplate<'stroke'>;

/** Far below what a saved line may have. A longer one goes on as another line. */
const MOST_POINTS = 2_000;
/** Places are saved in eighths of a unit. */
const STEPS = 8;

/** The line follows the pen. Shift draws a straight one in steps of 45 degrees. */
export function drawStroke(template: StrokeTemplate): Begin {
  return (press, context) => {
    if (press.device === 'touch' && context.penInUse) return continueWith(pan(press));
    return beginLine(template, press, context);
  };
}

function beginLine(
  template: StrokeTemplate,
  press: PointerInput,
  context: ToolContext,
): ReturnType<Begin> {
  const line = new StrokeDrawing(template.props.width, context.zoom);
  addTo(line, press, context);
  const gesture: Gesture = {
    name: 'draw',
    next(input, current) {
      if (input.type === 'abort') return finish({ type: 'withdraw' });
      if (input.type === 'wait' || input.pointer !== press.pointer) return continueWith(this);
      addTo(line, input, current);
      if (input.type === 'up') {
        return finish({ type: 'create', ...placed(template, ends(line.finish(), input)) });
      }
      const points = ends(line.points, input);
      if (points.length >= MOST_POINTS) {
        const next = beginLine(template, input, current);
        const saved = { type: 'create', ...placed(template, line.finish()) } as const;
        return { gesture: next.gesture, effects: [saved, ...next.effects] };
      }
      return continueWith(this, { type: 'draw', ...placed(template, points), guides: [] });
    },
  };
  return continueWith(gesture, { type: 'draw', ...placed(template, line.points), guides: [] });
}

function addTo(line: StrokeDrawing, { trail }: PointerInput, context: ToolContext): void {
  for (const { at, pressure } of trail) line.add({ ...context.toBoard(at), pressure });
}

/** Only the first and the last place for a straight line. */
function ends(points: readonly StrokePoint[], { shift }: PointerInput): readonly StrokePoint[] {
  const [first, last] = [points[0], points.at(-1)];
  if (!shift || first === undefined || last === undefined) return points;
  return [first, { ...last, ...closestTo(last, placesInSteps(first, last)) }];
}

function placed(
  template: StrokeTemplate,
  points: readonly StrokePoint[],
): { readonly template: StrokeTemplate; readonly corner: Point } {
  const corner = cornerOf(points);
  const props = { ...template.props, points: encodeStroke(points, corner) };
  return { template: { ...template, props }, corner };
}

/** Top left corner in the steps in which places are saved, so that a line stays exactly there. */
export function cornerOf(points: readonly Point[]): Point {
  const least = (values: readonly number[]): number =>
    Math.round(values.reduce((a, b) => Math.min(a, b), Infinity) * STEPS) / STEPS;
  return { x: least(points.map(({ x }) => x)), y: least(points.map(({ y }) => y)) };
}
