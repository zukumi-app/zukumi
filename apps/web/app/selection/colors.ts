import type { AnyInk, AnyMarker, AnyPaper, InkColor, MarkerColor, PaperColor } from '@zukumi/model';

/** Every colour that has a name. */
export type NamedColor = PaperColor | InkColor | MarkerColor | 'none' | 'usual';

/** Names of colour tokens, `null` for no colour. A free colour stands at the end of its name. */
export function fillToken(color: AnyPaper | 'none'): string | null {
  return color === 'none' ? null : `note-${color}`;
}

export function inkToken(color: AnyInk): string {
  return color === 'ink' ? 'ink' : `line-${color}`;
}

export function strokeToken(color: AnyInk | 'none' | 'usual'): string | null {
  if (color === 'usual') return 'frame-line';
  return color === 'none' ? null : inkToken(color);
}

export function markerToken(color: AnyMarker): string {
  return `marker-${color}`;
}

/** Text on paper has darker tones than lines on the board. */
export function paperInkToken(color: AnyInk): string {
  return color === 'ink' ? 'note-ink' : `note-text-${color}`;
}
