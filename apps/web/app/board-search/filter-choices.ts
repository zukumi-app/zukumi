import {
  inkColors,
  isFreeColor,
  objectKinds,
  paperColors,
  type AnyInk,
  type AnyPaper,
  type PaperColor,
  type SearchColor,
  type SearchFilter,
} from '@zukumi/model';
import { compareNames } from '@zukumi/model/service';
import { inkToken } from '../selection/colors';

const colorOrder: readonly SearchColor[] = [...paperColors, ...inkColors];

/** The same order on every board, whatever lies there first. */
export function inOrder({ kinds, colors, labels }: SearchFilter): SearchFilter {
  // Free colours come last, because they have no place of their own.
  const known = colorOrder.filter((color) => colors.includes(color));
  return {
    kinds: objectKinds.filter((kind) => kinds.includes(kind)),
    colors: [...known, ...colors.filter(isFreeColor).toSorted()],
    labels: labels.toSorted(compareNames),
  };
}

export function toggled<Value>(chosen: readonly Value[], value: Value): Value[] {
  return chosen.includes(value) ? chosen.filter((each) => each !== value) : [...chosen, value];
}

export function colorToken(color: SearchColor): string {
  return isPaper(color) ? `note-${color}` : inkToken(color);
}

function isPaper(color: AnyPaper | AnyInk): color is PaperColor {
  return (paperColors as readonly string[]).includes(color);
}
