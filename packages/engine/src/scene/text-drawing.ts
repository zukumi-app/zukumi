import { isAssignable, type BoardObject, type Id, type Rect } from '@zukumi/model';
import { type Matrix, placedAt, transformed, union } from '../geometry.ts';
import type { DrawItem, LaidOutText } from '../kinds/draw-item.ts';
import { viewOf } from '../kinds/index.ts';
import type { Placement, TextPlace } from '../kinds/kind-view.ts';
import { rectanglePath } from '../kinds/paths.ts';
import { hasItalic, layoutText, type StyledParagraph } from '../text/index.ts';
import { type TextTools, type SceneObject, ON_THE_BOARD } from './scene-object.ts';

/** Whose figure belongs to the drawing of an object. */
export function shownPersonOf(object: BoardObject): Id | null {
  if (object.kind === 'person_figure') return object.props.person;
  return isAssignable(object) ? object.props.assignee : null;
}

/** Whether some of its words follow from properties. Most shapes would only cost time. */
export function hasCaptions(object: BoardObject): boolean {
  if (object.kind === 'shape') return object.props.assignee !== null;
  return viewOf(object).captions !== undefined;
}

/** From the letters of a text to the coordinates of its object, without the scale. */
export function matrixOfText({ x, y, scale, turn = 0 }: TextPlace): Matrix {
  return placedAt(ON_THE_BOARD, { x: x * scale, y: y * scale, turn });
}

export function heightOf({ lines, lineHeight }: LaidOutText['layout']): number {
  return lines.length * lineHeight;
}

export function extentOf(
  object: BoardObject,
  { rect, matrix }: Pick<SceneObject, 'rect' | 'matrix'>,
  placement: Placement,
): Rect {
  const own = viewOf(object).extent?.(object, placement);
  if (own === undefined) return rect;
  const corners = [
    { x: own.x, y: own.y },
    { x: own.x + own.width, y: own.y },
    { x: own.x, y: own.y + own.height },
    { x: own.x + own.width, y: own.y + own.height },
  ].map((corner) => transformed(matrix, corner));
  return union([rect, ...corners.map((corner) => ({ ...corner, width: 0, height: 0 }))]) ?? rect;
}

/** Stands for an object that cannot be drawn. */
export function placeholder({ kind }: BoardObject, { x, y, width, height }: Rect): DrawItem {
  const corner = kind === 'connector' ? { x, y } : { x: 0, y: 0 };
  return {
    type: 'path',
    path: rectanglePath({ ...corner, width, height }),
    fill: null,
    stroke: { color: 'ink-soft', width: 2, style: 'dashed' },
  };
}

/** What the canvas shows of a text in a writing field, null if that is nothing. */
export function withoutLetters(text: LaidOutText): LaidOutText | null {
  const isAnything = text.layout.lines.some(
    ({ marker, parts }) =>
      marker !== null ||
      parts.some(({ look }) => look.underline || look.strike || look.href !== null),
  );
  return isAnything ? { ...text, isWritten: true } : null;
}

export function layOutText(
  paragraphs: readonly StyledParagraph[],
  place: TextPlace,
  { measure, splitWord, onItalic }: TextTools,
): LaidOutText {
  if (hasItalic(paragraphs)) onItalic?.();
  return {
    paragraphs: paragraphs.map(({ text }) => text),
    layout: layoutText(paragraphs, place, measure, splitWord),
    boxWidth: place.width,
  };
}

export function keyOf(place: TextPlace, paragraphs: readonly StyledParagraph[]): string {
  const { width, height, align, verticalAlign, attempts } = place;
  const [first] = attempts;
  const box = [width, height, align, verticalAlign, attempts.length, first?.fontSize];
  return JSON.stringify([box, paragraphs]);
}
