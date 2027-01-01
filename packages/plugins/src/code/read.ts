import { partsOf } from '../parts.ts';
import type { Language, Piece, Read, Words } from '../plugin.ts';
import { signsIn } from './grammars.ts';
import { languageOf } from './recognize.ts';

/** Keeps every line as it was written, and says what its words and signs are. */
export const read: Read = (text, language = 'auto') => {
  const found = language === 'auto' ? languageOf(text) : language;
  return [{ type: 'code', label: [], lines: linesIn(text, found), language: found }];
};

/** Every line with all its spaces. */
export function linesIn(text: string, language: Language): Words[] {
  const pieces: Piece[] = [];
  let end = 0;
  for (const { mark, ...sign } of signsIn(text, language)) {
    pieces.push({ start: end, end: sign.start }, { ...sign, marks: [mark] });
    end = sign.end;
  }
  pieces.push({ start: end, end: text.length });
  return linesOf(text, pieces);
}

/** A comment or a string may go over several lines. */
function linesOf(text: string, pieces: readonly Piece[]): Words[] {
  const lines: Piece[][] = [[]];
  for (const { start, end, ...look } of pieces) {
    for (const [index, part] of partsOf({ start, text: text.slice(start, end) }, '\n').entries()) {
      if (index > 0) lines.push([]);
      if (part.text === '') continue;
      lines.at(-1)?.push({ start: part.start, end: part.start + part.text.length, ...look });
    }
  }
  return lines;
}
