import { strokeStyles, type ShapeProps } from '@zukumi/model';
import type { BarOption } from '~/settings/option-levels';

type LineStyle = ShapeProps['strokeStyle'];

const rare: ReadonlySet<LineStyle> = new Set(['dash_dotted', 'zigzag', 'double']);

/** The styles to choose from. A rare one that is there already is shown to everybody. */
export function lineStylesFor(
  chosen: LineStyle | undefined,
  offered: (option: BarOption, isInUse: boolean) => boolean,
): LineStyle[] {
  return strokeStyles.filter((style) => !rare.has(style) || offered('rareLines', style === chosen));
}
