import {
  inkColors,
  objectKinds,
  paperColors,
  type InkColor,
  type PaperColor,
  type SearchColor,
  type SearchFilter,
} from '@zukumi/model';
import { compareNames } from '@zukumi/model/service';
import { inkToken } from '../selection/colors';

const colorOrder: readonly SearchColor[] = [...paperColors, ...inkColors];

/** The same order on every board, whatever lies there first. */
export function inOrder({ kinds, colors, labels }: SearchFilter): SearchFilter {
  return {
    kinds: objectKinds.filter((kind) => kinds.includes(kind)),
    colors: colorOrder.filter((color) => colors.includes(color)),
    labels: labels.toSorted(compareNames),
  };
}

export function toggled<Value>(chosen: readonly Value[], value: Value): Value[] {
  return chosen.includes(value) ? chosen.filter((each) => each !== value) : [...chosen, value];
}

export function colorToken(color: SearchColor): string {
  return isPaper(color) ? `note-${color}` : inkToken(color);
}

function isPaper(color: PaperColor | InkColor): color is PaperColor {
  return (paperColors as readonly string[]).includes(color);
}
