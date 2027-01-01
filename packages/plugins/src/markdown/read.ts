import { linesIn } from '../code/read.ts';
import { languageNamed } from '../code/recognize.ts';
import { partsOf, type Part } from '../parts.ts';
import type { Block, ListItem, Read, Words } from '../plugin.ts';
import { asWritten, piecesIn, trimmed } from './pieces.ts';
import { tableAt } from './table.ts';

interface Found {
  /** Null for an empty line. */
  readonly block: Block | null;
  /** The first line after it. */
  readonly next: number;
}

/** Reads Markdown line by line. Whatever has no meaning in it stays as it was written. */
export const read: Read = (text) => blocksIn(partsOf({ start: 0, text }, '\n'), 0);

function blocksIn(lines: readonly Part[], depth: number): Block[] {
  const blocks: Block[] = [];
  let ordinary: Words[] = [];
  const endParagraph = (): void => {
    if (ordinary.length > 0) blocks.push({ type: 'paragraph', lines: ordinary });
    ordinary = [];
  };
  let at = 0;
  for (let line = lines[at]; line !== undefined; line = lines[at]) {
    const found = special(lines, at, depth);
    if (found === null) {
      ordinary.push(piecesIn(line));
      at += 1;
      continue;
    }
    endParagraph();
    if (found.block !== null) blocks.push(found.block);
    at = found.next;
  }
  endParagraph();
  return blocks;
}

/** Null at an ordinary line. */
function special(lines: readonly Part[], at: number, depth: number): Found | null {
  if (isEmpty(lines[at])) return { block: null, next: at + 1 };
  return (
    code(lines, at) ??
    quote(lines, at, depth) ??
    heading(lines, at) ??
    separator(lines, at) ??
    list(lines, at, depth) ??
    tableAt(lines, at) ??
    underlined(lines, at)
  );
}

function isEmpty(line: Part | undefined): boolean {
  return line?.text.trim() === '';
}

function behind(length: number, { start, text }: Part): Part {
  return { start: start + length, text: text.slice(length) };
}

interface Fence {
  readonly indent: number;
  readonly sign: string;
  /** What stands behind it, such as the name of a language. */
  readonly label: Part;
}

const fenceSign = /^\s*(`{3,}|~{3,})/;

function fenceIn(line: Part): Fence | null {
  const [all = '', sign] = fenceSign.exec(line.text) ?? [];
  if (sign === undefined) return null;
  const label = trimmed(behind(all.length, line));
  // Code within a line can begin alike, but it ends in the same line.
  if (sign.startsWith('`') && label.text.includes('`')) return null;
  return { indent: all.length - sign.length, sign, label };
}

/** Nothing between two fences has a meaning. Without a second one that is all of the rest. */
function code(lines: readonly Part[], at: number): Found | null {
  const line = lines[at];
  const fence = line === undefined ? null : fenceIn(line);
  if (fence === null) return null;
  let end = at + 1;
  while (end < lines.length && !isEndOf(fence, lines[end])) end += 1;
  const own = coloured(
    lines.slice(at + 1, end).map((each) => outdented(each, fence)),
    fence.label.text,
  );
  const block = { type: 'code', label: asWritten(fence.label), lines: own } as const;
  return { block: own.length === 0 ? { ...block, lines: [[]] } : block, next: end + 1 };
}

/** Without a language that is known, nobody can say what a word in it is. */
function coloured(lines: readonly Part[], label: string): Words[] {
  const language = languageNamed(label.split(/\s/, 1).join());
  if (language === null) return lines.map(asWritten);
  let start = 0;
  const found = linesIn(lines.map(({ text }) => text).join('\n'), language);
  return lines.map((line, index) => {
    const shift = line.start - start;
    start += line.text.length + 1;
    return (found[index] ?? []).map((piece) => ({
      ...piece,
      start: piece.start + shift,
      end: piece.end + shift,
    }));
  });
}

/** At least as long as the first fence, and with nothing behind it. */
function isEndOf({ sign }: Fence, line: Part | undefined): boolean {
  const text = line?.text.trim() ?? '';
  return text.startsWith(sign) && text.replaceAll(sign.charAt(0), '') === '';
}

/** Code within a list stands as far to the right as its fence. */
function outdented(line: Part, { indent }: Fence): Part {
  return behind(Math.min(indent, line.text.length - line.text.trimStart().length), line);
}

/** Right before a number it compares. */
const quoteSign = /^\s*>(?![\d=]) ?/;
/** Any deeper ones show their signs. */
const deepestQuote = 4;

/** All lines with the sign. What stands behind it is read like any other text. */
function quote(lines: readonly Part[], at: number, depth: number): Found | null {
  if (depth === deepestQuote) return null;
  const own: Part[] = [];
  for (let line = lines[at]; line !== undefined; line = lines[at + own.length]) {
    const [sign] = quoteSign.exec(line.text) ?? [];
    if (sign === undefined) break;
    own.push(behind(sign.length, line));
  }
  const blocks = blocksIn(own, depth + 1);
  return blocks.length === 0 ? null : { block: { type: 'quote', blocks }, next: at + own.length };
}

const headingSign = /^\s*(#{1,6}) +(?=\S)/;
/** Some people write the same signs behind the words as well. */
const headingEnd = /(?<=\S)\s+#+\s*$/;
const headingLevels = [1, 2, 3] as const;

function heading(lines: readonly Part[], at: number): Found | null {
  const line = lines[at];
  const [all, sign = ''] = headingSign.exec(line?.text ?? '') ?? [];
  if (line === undefined || all === undefined) return null;
  const level = headingLevels[sign.length - 1] ?? 3;
  const { start, text } = behind(all.length, line);
  const words = piecesIn({ start, text: text.replace(headingEnd, '') });
  return { block: { type: 'heading', level, words }, next: at + 1 };
}

const underline = /^\s*(?:={3,}|-{3,})\s*$/;

/** An ordinary line with signs below it is a heading, too. */
function underlined(lines: readonly Part[], at: number): Found | null {
  const [line, below] = [lines[at], lines[at + 1]?.text ?? ''];
  if (line === undefined || !underline.test(below)) return null;
  const level = below.includes('=') ? 1 : 2;
  return { block: { type: 'heading', level, words: piecesIn(trimmed(line)) }, next: at + 2 };
}

const separatorSign = /^\s*([-*_])(?:\s*\1){2,}\s*$/;

function separator(lines: readonly Part[], at: number): Found | null {
  const isOne = separatorSign.test(lines[at]?.text ?? '');
  return isOne ? { block: { type: 'separator' }, next: at + 1 } : null;
}

const itemSign = /^\s*([-*+]|\d{1,9}[.)]) +/;
const deepestLevel = 4;

/** An item in which others can stand. */
interface Outer {
  readonly indent: number;
  readonly level: number;
}

/** Items, and lines that go on with one of them. Empty lines between them do not count. */
function list(lines: readonly Part[], at: number, depth: number): Found | null {
  const items: ListItem[] = [];
  const outer: Outer[] = [];
  let next = at;
  for (let index = at; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined || isEmpty(line)) continue;
    const item = itemIn(line, outer);
    // Whatever has a meaning of its own ends the list, and so does a line at its edge.
    const goesOn = item === null && index > at && special(lines, index, depth) === null;
    const found = goesOn ? furtherLine(line, outer) : item;
    if (found === null) break;
    items.push(found);
    next = index + 1;
  }
  return next === at ? null : { block: { type: 'list', items }, next };
}

/** An item belongs to the next one above it that begins at least two spaces before it. */
function itemIn(line: Part, outer: Outer[]): ListItem | null {
  const [all, sign = ''] = itemSign.exec(line.text) ?? [];
  if (all === undefined || separatorSign.test(line.text)) return null;
  const indent = indentOf(line);
  while ((outer.at(-1)?.indent ?? -1) >= indent) outer.pop();
  const parent = outer.findLast((each) => each.indent <= indent - 2);
  const level = parent === undefined ? 0 : Math.min(parent.level + 1, deepestLevel);
  outer.push({ indent, level });
  const { start } = trimmed(line);
  const range = { start, end: start + sign.length };
  return { level, sign: range, words: piecesIn(behind(all.length, line)) };
}

/** It goes on with the next item above it that begins before it. */
function furtherLine(line: Part, outer: readonly Outer[]): ListItem | null {
  const item = outer.findLast(({ indent }) => indent < indentOf(line));
  return item === undefined ? null : { level: item.level, words: piecesIn(trimmed(line)) };
}

/** A tab is as wide as four spaces. */
function indentOf({ text }: Part): number {
  const space = text.slice(0, text.length - text.trimStart().length);
  return space.replaceAll('\t', '    ').length;
}
