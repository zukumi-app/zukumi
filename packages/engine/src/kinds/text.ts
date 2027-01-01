import { tokens } from '@zukumi/design';
import { textPadding, type ObjectOf } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { fixedSize } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import { inkName } from './ink-name.ts';
import type { KindView } from './kind-view.ts';
import { roundedPath } from './paths.ts';

/** Width up to which text without a chosen width grows, in em. */
const LARGEST_WIDTH = tokens.boardObjects.text.maxWidthEm;
/** Letters that are equally wide look larger than others, in em. */
const CODE_SIZE = Number.parseFloat(tokens.typography.code.fontSize);

/** The size of a program within a text of this size. */
export function codeSize(em: number): number {
  return CODE_SIZE * em;
}

export const textView: KindView<'text'> = {
  textBox({ props }: ObjectOf<'text'>) {
    const padding = textPadding(props);
    const isCode = props.readAs === 'code';
    return {
      x: padding,
      y: padding,
      scale: 1,
      width: Math.max(1, props.width - 2 * padding),
      height: null,
      align: 'start',
      attempts: fixedSize(isCode ? codeSize(props.fontSize) : props.fontSize),
      isCode,
      color: inkName(props.color),
      growsTo: props.sizing === 'auto' ? props.fontSize * LARGEST_WIDTH : null,
    };
  },

  measure({ props }, sizeOf) {
    const padding = textPadding(props);
    if (padding === 0) return undefined;
    return { width: props.width, height: sizeOf('text').height + 2 * padding };
  },

  draw({ props }, context) {
    const padding = textPadding(props);
    const text = context.text('text');
    const place = { x: padding, y: padding, scale: 1 };
    const letters: DrawItem[] =
      text === null ? [] : [{ type: 'text', text, color: inkName(props.color), ...place }];
    if (padding === 0) return letters;
    const area = { x: 0, y: 0, width: props.width, height: context.height };
    return [
      {
        type: 'path',
        path: roundedPath(area, tokens.rounded.md),
        fill: 'raised',
        stroke: { color: 'frame-line', width: 1, style: 'solid' },
      },
      ...(context.page ?? letters),
    ];
  },

  hit({ props }, point, tolerance, { height }) {
    const rect = { x: 0, y: 0, width: props.width, height };
    return contains(grow(rect, tolerance), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,
};
