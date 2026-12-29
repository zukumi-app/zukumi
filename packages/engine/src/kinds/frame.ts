import { tokens } from '@zukumi/design';
import { contains, grow } from '../geometry.ts';
import type { KindView } from './kind-view.ts';
import { roundedPath } from './paths.ts';
import { titleArea, titleItems, titlePlace, withTitleAbove } from './title-above.ts';

const RADIUS = { compact: tokens.rounded.frame, regular: tokens.rounded.md } as const;
const LINE_WIDTH = 1;

export const frameView: KindView<'frame'> = {
  textBox: ({ props }, ...[, , { titleScale }]) => titlePlace(props, titleScale),

  draw(object, context) {
    const { width, height, density, fill } = object.props;
    return [
      {
        type: 'path',
        path: roundedPath({ x: 0, y: 0, width, height }, RADIUS[density]),
        fill: fill === 'none' ? null : `note-${fill}`,
        stroke: { color: 'frame-line', width: LINE_WIDTH, style: 'solid' },
      },
      ...titleItems(context.text('text'), titlePlace(object.props, context.titleScale)),
    ];
  },

  /** What lies within stays reachable, so a frame is only caught at its edge and its title. */
  hit({ props, texts }, point, tolerance, { titleScale }) {
    const { width, height } = props;
    const own = { x: 0, y: 0, width, height };
    const reach = tolerance + LINE_WIDTH / 2;
    const isAtEdge = contains(grow(own, reach), point) && !contains(grow(own, -reach), point);
    if (isAtEdge) return { type: 'edge' };
    return contains(titleArea(texts['text'], props, titleScale), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,

  extent: ({ props }, { titleScale }) => withTitleAbove(props, titleScale),
};
