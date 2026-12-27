import { tokens } from '@zukumi/design';
import type { PathCommand } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import type { KindView } from './kind-view.ts';
import { titleArea, titleItems, titlePlace, withTitleAbove } from './title-above.ts';

const { frame: RADIUS } = tokens.rounded;
const LINE_WIDTH = 1;
/** Distance of the control points that makes four curves a circle, as a share of the radius. */
const ROUNDNESS = 0.5523;

export const frameView: KindView<'frame'> = {
  textBox: ({ props }, _field, _way, _sizeOf, titleScale) => titlePlace(props.width, titleScale),

  draw(object, context) {
    const { width, height, fill } = object.props;
    return [
      {
        type: 'path',
        path: roundedRectangle(width, height),
        fill: fill === 'none' ? null : `note-${fill}`,
        stroke: { color: 'frame-line', width: LINE_WIDTH, style: 'solid' },
      },
      ...titleItems(context.text('text'), titlePlace(width, context.titleScale)),
    ];
  },

  /** What lies within stays reachable, so a frame is only caught at its edge and its title. */
  hit({ props, texts }, point, tolerance, { titleScale }) {
    const { width, height } = props;
    const own = { x: 0, y: 0, width, height };
    const reach = tolerance + LINE_WIDTH / 2;
    const isAtEdge = contains(grow(own, reach), point) && !contains(grow(own, -reach), point);
    if (isAtEdge) return { type: 'edge' };
    return contains(titleArea(texts.text, width, titleScale), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,

  extent: ({ props }, { titleScale }) => withTitleAbove(props, titleScale),
};

function roundedRectangle(width: number, height: number): PathCommand[] {
  const radius = Math.min(RADIUS, width / 2, height / 2);
  const control = radius * (1 - ROUNDNESS);
  const [right, bottom] = [width - radius, height - radius];
  return [
    ['M', radius, 0],
    ['L', right, 0],
    ['C', width - control, 0, width, control, width, radius],
    ['L', width, bottom],
    ['C', width, height - control, width - control, height, right, height],
    ['L', radius, height],
    ['C', control, height, 0, height - control, 0, bottom],
    ['L', 0, radius],
    ['C', 0, control, control, 0, radius, 0],
    ['Z'],
  ];
}
