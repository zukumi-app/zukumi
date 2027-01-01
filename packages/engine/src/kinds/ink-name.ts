import { type AnyInk, type AnyPaper, isDarkPaper, isFreeColor } from '@zukumi/model';
import type { ColorName } from './draw-item.ts';

export function inkName(color: AnyInk): ColorName {
  return color === 'ink' ? 'ink' : `line-${color}`;
}

/** Colour of words and signs on a paper, dark ones or bright ones, whichever can be read on it. */
export function inkOn(paper: AnyPaper, ink: AnyInk | 'meta' = 'ink'): ColorName {
  return isDarkPaper(paper) ? `note-bright-${ink}` : darkInk(ink);
}

/** Colour of some characters in a text, on the same ground as the text around them. */
export function inkWithin(text: ColorName, color: AnyInk): ColorName {
  if (text.startsWith('note-bright-')) return `note-bright-${color}`;
  return text.startsWith('note-') ? darkInk(color) : inkName(color);
}

/** Dark enough for every paper of the design. */
function darkInk(ink: AnyInk | 'meta'): ColorName {
  return ink === 'ink' || ink === 'meta' || isFreeColor(ink) ? `note-${ink}` : `note-text-${ink}`;
}
