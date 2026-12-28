import { tokens } from '@zukumi/design';
import type { BoardObject, Rect } from '@zukumi/model';
import { insetOn } from '../board/badge-place.ts';
import type { DrawGroup, DrawItem } from '../kinds/draw-item.ts';
import { roundedPath } from '../kinds/paths.ts';
import type { TextTools } from '../scene/scene-object.ts';
import { fixedSize, layoutText, plainParagraph } from '../text/index.ts';

const HEIGHT = 24;
const PADDING = tokens.spacing[2];
const FONT_SIZE = tokens.typography.tiny.fontSize;

/** The votes for an object, at the same corner as on the board. They stay upright. */
export function voteMark(
  { object, rect }: { readonly object: BoardObject; readonly rect: Rect },
  votes: string,
  { measure, splitWord }: TextTools,
): DrawGroup {
  const width = Math.max(HEIGHT, measure.width(votes, FONT_SIZE, 'regular') + 2 * PADDING);
  const box = { width, height: HEIGHT, align: 'center', attempts: fixedSize(FONT_SIZE) } as const;
  const layout = layoutText([plainParagraph(votes)], box, measure, splitWord);
  const plate: DrawItem = {
    type: 'path',
    path: roundedPath({ x: 0, y: 0, width, height: HEIGHT }, HEIGHT / 2),
    fill: 'raised',
    stroke: { color: 'line', width: 1, style: 'solid' },
  };
  const [x, y] = [rect.x + rect.width - width, rect.y + rect.height - insetOn(object)];
  return {
    object: `${object.id}-votes`,
    matrix: [1, 0, 0, 1, x, y],
    bounds: { x, y, width, height: HEIGHT },
    opacity: 1,
    items: [
      plate,
      {
        type: 'text',
        text: { paragraphs: [votes], layout, boxWidth: width },
        color: 'ink',
        x: 0,
        y: 0,
        scale: 1,
      },
    ],
  };
}
