import { tokens } from '@zukumi/design';
import type { ObjectOf } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { fixedSize } from '../text/index.ts';
import { inkName } from './ink-name.ts';
import type { KindView } from './kind-view.ts';

/** Width up to which text without a chosen width grows, in em. */
const LARGEST_WIDTH = tokens.boardObjects.text.maxWidthEm;

export const textView: KindView<'text'> = {
  textBox: ({ props }: ObjectOf<'text'>) => ({
    x: 0,
    y: 0,
    scale: 1,
    width: props.width,
    height: null,
    align: 'start',
    attempts: fixedSize(props.fontSize),
    color: inkName(props.color),
    growsTo: props.sizing === 'auto' ? props.fontSize * LARGEST_WIDTH : null,
  }),

  draw(object, context) {
    const text = context.text('text');
    if (text === null) return [];
    return [{ type: 'text', text, color: inkName(object.props.color), x: 0, y: 0, scale: 1 }];
  },

  hit({ props }, point, tolerance, { height }) {
    const rect = { x: 0, y: 0, width: props.width, height };
    return contains(grow(rect, tolerance), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,
};
