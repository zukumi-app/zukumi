import type { Language, ParagraphAttrs } from '@zukumi/model';
import type { TextPart } from '../kinds/kind-view.ts';
import type { StyledParagraph } from '../text/index.ts';
import type { Sign } from './sign.ts';

const VISUALLY_HIDDEN =
  'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);';

/** Headings, lists, tables, code and quotes of a text, for everyone who cannot see them. */
export function tellParts(sign: Sign, parts: readonly TextPart[], lang: Language): void {
  // Screen readers only go through what is in a document, not through the board around it.
  tellAll(sign.add(VISUALLY_HIDDEN, { role: 'document', lang }), parts);
}

function tellAll(page: Sign, parts: readonly TextPart[]): void {
  for (const part of parts) {
    if (part.type === 'table') tellTable(page, part.rows);
    else if (part.type === 'code') tellCode(page, part);
    else if (part.type === 'quote') tellAll(tell(page, 'blockquote'), part.parts);
    else if (part.type === 'separator') tell(page, 'separator');
    else tellWords(page, part);
  }
}

type Words = Omit<Extract<TextPart, { type: 'words' }>, 'type'>;

function tellWords(page: Sign, { level, paragraphs }: Words): void {
  const isList = paragraphs.some(({ list }) => list !== null);
  const around = isList ? tell(page, 'list') : page;
  let item = around;
  for (const { text, list, number, goesOn } of paragraphs) {
    const words = number === null ? text : `${String(number)}. ${text}`;
    if (level > 0) tell(around, 'heading', words, { 'aria-level': String(level) });
    else if (list === null) tell(around, 'paragraph', words);
    else if (goesOn === true) tell(item, 'paragraph', words);
    else item = tellItem(around, words, list);
  }
}

/** Nobody can tick a box while the signs of a text are read, it only says what is done. */
function tellItem(around: Sign, words: string, { list, level, checked }: ParagraphAttrs): Sign {
  const place = { 'aria-level': String(level + 1) };
  if (list !== 'check') return tell(around, 'listitem', words, place);
  const item = tell(around, 'listitem', '', place);
  const state = { 'aria-checked': String(checked === true), 'aria-disabled': 'true' };
  tell(item, 'checkbox', words, state);
  return item;
}

function tellTable(page: Sign, rows: readonly (readonly StyledParagraph[])[]): void {
  const table = tell(page, 'table');
  for (const [index, cells] of rows.entries()) {
    const row = tell(table, 'row');
    for (const { text } of cells) tell(row, index === 0 ? 'columnheader' : 'cell', text);
  }
}

function tellCode(page: Sign, { label, paragraphs }: Extract<TextPart, { type: 'code' }>): void {
  if (label !== null) tell(page, 'paragraph', label.text);
  const code = tell(page, 'code');
  for (const { text } of paragraphs) tell(code, 'paragraph', text);
}

function tell(
  around: Sign,
  role: string,
  words = '',
  more: Readonly<Record<string, string>> = {},
): Sign {
  const sign = around.add('', { role, ...more });
  sign.element.textContent = words;
  return sign;
}
