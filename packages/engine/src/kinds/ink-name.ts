import type { InkColor } from '@zukumi/model';
import type { ColorName } from './draw-item.ts';

export function inkName(color: InkColor): ColorName {
  return color === 'ink' ? 'ink' : `line-${color}`;
}

/** Colour of some characters in a text. On paper it is dark enough for every sheet. */
export function inkWithin(text: ColorName, color: InkColor): ColorName {
  if (!text.startsWith('note-')) return inkName(color);
  return color === 'ink' ? 'note-ink' : `note-text-${color}`;
}
