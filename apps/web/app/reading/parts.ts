import { tokens } from '@zukumi/design';
import type { StyledParagraph, StyledRun, TextPart } from '@zukumi/engine';
import type { GivenText, InkColor, Mark, TextDirection } from '@zukumi/model';
import type {
  Block,
  CodeMark,
  ListItem,
  Mark as PluginMark,
  Piece,
  TextRange,
  Words,
} from '@zukumi/plugins';

/** Whether the words are those of a heading or a program. */
type Role = 'usual' | 'strong' | 'code';

const inks: Readonly<Record<CodeMark, InkColor>> = {
  comment: 'grey',
  string: 'green',
  number: 'amber',
  keyword: 'violet',
  name: 'petrol',
};
/** Letters that are equally wide look larger than those around them. */
const shareOfCode = Number.parseFloat(tokens.typography.code.fontSize);
/** The usual width of a tab, which letters on the board do not have. */
const tab = '    ';

/** For each character that has them, the marks somebody has given it. */
type Marks = ReadonlyMap<number, readonly Mark[]>;
interface Source {
  readonly text: string;
  readonly marks: Marks;
  /** For each character of a line, the direction that somebody has chosen for it. */
  readonly directions: ReadonlyMap<number, TextDirection>;
}

/** What the board draws of a text that a plugin has read. */
export function partsOf(
  { text, looks, directions }: Omit<GivenText, 'starts'>,
  blocks: readonly Block[],
): TextPart[] {
  const source = {
    text,
    marks: byCharacter(looks, ({ marks }) => marks),
    directions: byCharacter(directions, ({ direction }) => direction),
  };
  return blocks.map((block) => partOf(source, block));
}

function byCharacter<Range extends TextRange, Value>(
  ranges: readonly Range[],
  valueOf: (range: Range) => Value,
): ReadonlyMap<number, Value> {
  const values = new Map<number, Value>();
  for (const range of ranges) {
    for (let at = range.start; at < range.end; at += 1) values.set(at, valueOf(range));
  }
  return values;
}

function partOf(source: Source, block: Block): TextPart {
  switch (block.type) {
    case 'heading':
      return {
        type: 'words',
        level: block.level,
        paragraphs: [styled(source, block.words, 'strong')],
      };
    case 'paragraph':
      return {
        type: 'words',
        level: 0,
        paragraphs: block.lines.map((line) => styled(source, line)),
      };
    case 'list':
      return {
        type: 'words',
        level: 0,
        paragraphs: block.items.map((item) => listed(source, item)),
      };
    case 'table': {
      const roleOf = (row: number): Role => (row === 0 ? 'strong' : 'usual');
      return {
        type: 'table',
        rows: block.rows.map((row, index) =>
          row.map((cell) => styled(source, cell, roleOf(index))),
        ),
        sides: block.sides,
      };
    }
    case 'code':
      return {
        type: 'code',
        label: block.label.length === 0 ? null : labelled(source, block.label),
        paragraphs: block.lines.map((line) => styled(source, line, 'code')),
      };
    case 'quote':
      return { type: 'quote', parts: block.blocks.map((each) => partOf(source, each)) };
    case 'separator':
      return block;
  }
}

/** The name of a language runs like the program below it. */
function labelled(source: Source, label: Words): StyledParagraph {
  return { ...styled(source, label), direction: 'ltr' };
}

/** Numbers stay as they were written, because a date at the beginning of a line looks like one. */
function listed(source: Source, { level, sign, words }: ListItem): StyledParagraph {
  if (sign === undefined) {
    return { ...styled(source, words), list: { list: 'bullet', level }, goesOn: true };
  }
  // The sign stands on the chosen side before there are any words.
  const direction = directionAt(source, sign);
  const number = Number.parseInt(source.text.slice(sign.start, sign.end), 10);
  if (!Number.isNaN(number)) {
    return { ...styled(source, words), direction, list: { list: 'number', level }, number };
  }
  const box = boxIn(source.text, sign, words);
  if (box === null) return { ...styled(source, words), direction, list: { list: 'bullet', level } };
  const list = { list: 'check', level, checked: box.checked } as const;
  return { ...styled(source, box.words), direction, list };
}

interface Box {
  readonly checked: boolean;
  /** Those behind it. */
  readonly words: Words;
}

const boxSign = /^\[([ xX])\] /;

/** The box right behind the sign of an item. Behind any other sign it is some of the words. */
function boxIn(text: string, sign: TextRange, [first, ...others]: Words): Box | null {
  if (first === undefined || text.slice(sign.end, first.start).trim() !== '') return null;
  const [box, state] = boxSign.exec(text.slice(first.start, first.end)) ?? [];
  if (box === undefined) return null;
  const start = first.start + box.length;
  const words = start === first.end ? others : [{ ...first, start }, ...others];
  return { checked: state !== ' ', words };
}

function styled(source: Source, words: Words, role: Role = 'usual'): StyledParagraph {
  const runs: StyledRun[] = [];
  let shown = '';
  const pieces = role === 'code' ? words.flatMap((piece) => aroundTabs(source.text, piece)) : words;
  for (const { start, end, marks } of pieces.flatMap((piece) => alikeIn(source.marks, piece))) {
    const from = shown.length;
    const part = source.text.slice(start, end);
    shown += role === 'code' ? part.replaceAll('\t', tab) : part;
    const look = lookOf(role, marks, source.marks.get(start));
    runs.push({ start: from, end: shown.length, written: start, ...look });
  }
  // Programs run from left to right in every language.
  const direction = role === 'code' ? 'ltr' : directionAt(source, words[0]);
  return { text: shown, runs, list: null, direction, number: null };
}

/** Null if the first letter decides. */
function directionAt({ directions }: Source, range: TextRange | undefined): TextDirection | null {
  return range === undefined ? null : (directions.get(range.start) ?? null);
}

/** Behind a tab, characters would no longer stand as far on as they were written. */
function aroundTabs(text: string, piece: Piece): Piece[] {
  let { start } = piece;
  return text
    .slice(piece.start, piece.end)
    .split(/(?=\t)|(?<=\t)/)
    .map(({ length }) => {
      const part = { ...piece, start, end: start + length };
      start += length;
      return part;
    });
}

/** Parts of a piece in which every character has the same marks. */
function alikeIn(marks: Marks, piece: Piece): Piece[] {
  if (marks.size === 0) return [piece];
  const parts: Piece[] = [];
  let { start } = piece;
  for (let at = start + 1; at <= piece.end; at += 1) {
    if (at < piece.end && marks.get(at) === marks.get(start)) continue;
    parts.push({ ...piece, start, end: at });
    start = at;
  }
  return parts;
}

/** What the signs say and what somebody has chosen without them add up. */
function lookOf(
  role: Role,
  marks: readonly PluginMark[] = [],
  given: readonly Mark[] = [],
): Omit<StyledRun, 'start' | 'end' | 'written'> {
  const has = (type: Mark['type']): boolean =>
    marks.some((mark) => mark === type) || given.some((own) => own.type === type);
  const chosen = given.find((own) => own.type === 'color')?.attrs.color ?? null;
  return {
    ...(marks.includes('code')
      ? { face: 'mono', share: shareOfCode }
      : { face: faceOf(has('italic'), role === 'strong' || has('bold')) }),
    color: chosen ?? marks.filter(isOfCode).map((mark) => inks[mark])[0] ?? null,
    underline: has('underline'),
    strike: has('strike'),
    href: null,
  };
}

function isOfCode(mark: PluginMark): mark is CodeMark {
  return Object.hasOwn(inks, mark);
}

function faceOf(isItalic: boolean, isBold: boolean): StyledRun['face'] {
  if (isItalic) return isBold ? 'bold_italic' : 'italic';
  return isBold ? 'bold' : 'regular';
}
