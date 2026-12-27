import type { InkColor, PaperColor } from '@zukumi/model';

/** Names of colour tokens, `null` for no colour. */
export function fillToken(color: PaperColor | 'none'): string | null {
  return color === 'none' ? null : `note-${color}`;
}

export function inkToken(color: InkColor): string {
  return color === 'ink' ? 'ink' : `line-${color}`;
}

export function strokeToken(color: InkColor | 'none'): string | null {
  return color === 'none' ? null : inkToken(color);
}

/** Text on paper has darker tones than lines on the board. */
export function paperInkToken(color: InkColor): string {
  return color === 'ink' ? 'note-ink' : `note-text-${color}`;
}
