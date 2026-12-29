import type { Id, Point } from '@zukumi/model';
import { following } from './reshape.ts';
import {
  continueWith,
  type Effect,
  finish,
  hasMoved,
  type LineGrip,
  type PointerInput,
  type Step,
  type ToolContext,
} from './tool.ts';

/** Changes the size or the place of a row or a column, and selects what it belongs to. */
export function rearrange(
  press: PointerInput,
  { object, grip }: { readonly object: Id; readonly grip: LineGrip },
  context: ToolContext,
): Step {
  const first: Effect[] = [];
  if (!context.selection.includes(object)) {
    first.push({ type: 'select', objects: context.unitOf(object, new Set(context.selection)) });
  }
  const [part, kind, id = ''] = grip.split('/');
  if (part === 'order' && (kind === 'rows' || kind === 'columns')) {
    first.push({ type: 'choose_line', object, line: `${kind}/${id}` });
  }
  if (press.clicks === 2 && part === 'size') {
    return finish(...first, { type: 'fit_line', object, grip });
  }
  const from = context.toBoard(press.at);
  const show = (to: Point): Effect => ({ type: 'rearrange', object, grip, from, to });
  // A hand is never quite still, and a click changes nothing.
  let isDragged = false;
  const pointed = (input: PointerInput, current: ToolContext): Point => {
    isDragged ||= hasMoved(press, input);
    return isDragged ? current.toBoard(input.at) : from;
  };
  return continueWith(following(press, 'scale', show, pointed), ...first);
}
