import { matchesOf } from '@zukumi/model';

export interface TextPart {
  readonly text: string;
  readonly isMatch: boolean;
}

/** Splits a text at every match. */
export function highlight(text: string, search: string): TextPart[] {
  const parts: TextPart[] = [];
  let shown = 0;
  for (const { start, end } of matchesOf(text, search)) {
    if (start > shown) parts.push({ text: text.slice(shown, start), isMatch: false });
    parts.push({ text: text.slice(start, end), isMatch: true });
    shown = end;
  }
  if (shown < text.length) parts.push({ text: text.slice(shown), isMatch: false });
  return parts;
}
