import { figureLabel, kinds, type ObjectOf } from '@zukumi/model';
import { grow } from '../geometry.ts';
import { fixedSize, lineHeightOf } from '../text/index.ts';
import { initialsBox } from './circle-size.ts';
import type { DrawItem } from './draw-item.ts';
import type { KindView } from './kind-view.ts';
import { oneLine } from './one-line.ts';
import { ellipsePath } from './paths.ts';
import { circleItems } from './person-circle.ts';

const FONT_SIZE = 16;
const LINE_HEIGHT = lineHeightOf(FONT_SIZE);
const RING = 4;
const SHADOW_DEPTH = 2;
const SHADOW_OPACITY = 0.16;
const INITIALS = 'initials';

function sideOf({ props }: ObjectOf<'person_figure'>): number {
  return kinds.person_figure.size(props).width;
}

export const personFigureView: KindView<'person_figure'> = {
  captions({ props: { person } }, tools): Readonly<Record<string, string>> {
    const { label = '', initials = '' } = tools.figureOf?.(person) ?? {};
    return {
      ...(label === '' ? {} : { name: label }),
      ...(initials === '' ? {} : { [INITIALS]: initials }),
    };
  },

  textBox(figure, field) {
    const side = sideOf(figure);
    if (field === INITIALS) return initialsBox({ x: 0, y: 0, size: side });
    return {
      x: (side - figureLabel.width) / 2,
      y: side + figureLabel.distance,
      scale: 1,
      width: figureLabel.width - FONT_SIZE,
      height: LINE_HEIGHT,
      align: 'start',
      attempts: fixedSize(FONT_SIZE),
      color: 'ink',
      growsTo: null,
    };
  },

  draw(figure, context) {
    const side = sideOf(figure);
    const name = context.text('name');
    const line = name === null ? null : oneLine(name, FONT_SIZE);
    const label = (line?.parts ?? []).map((part): DrawItem => ({
      type: 'text',
      text: part.text,
      color: 'ink',
      x: (side - (line?.width ?? 0)) / 2 + part.start,
      y: side + figureLabel.distance,
      scale: 1,
    }));
    const shadow = { x: 0, y: SHADOW_DEPTH, width: side, height: side };
    const place = { x: 0, y: 0, size: side, ring: RING };
    return [
      {
        type: 'path',
        path: ellipsePath(shadow),
        fill: 'note-ink',
        stroke: null,
        opacity: SHADOW_OPACITY,
      },
      ...circleItems(
        context.figureOf?.(figure.props.person) ?? null,
        place,
        context.text(INITIALS),
      ),
      ...label,
    ];
  },

  hit(figure, point, tolerance) {
    const radius = sideOf(figure) / 2;
    const distance = Math.hypot(point.x - radius, point.y - radius);
    return distance <= radius + tolerance ? { type: 'body' } : null;
  },

  opacity: () => 1,

  extent(figure) {
    const side = sideOf(figure);
    const { distance, width, height } = figureLabel;
    const words = { x: (side - width) / 2, y: 0, width, height: side + distance + height };
    return grow(words, 1);
  },
};
