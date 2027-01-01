import {
  createListCounter,
  type ParagraphAttrs,
  type RichText,
  type TextDirection,
  type TextNode,
} from './rich-text.ts';

/** A text as somebody would type it, with the signs of its lists in front of the items. */
export interface GivenText {
  readonly text: string;
  /** Where the characters of each paragraph begin, behind the sign. */
  readonly starts: readonly number[];
  /** What somebody has made bold or coloured without any signs. A plugin does not learn about it. */
  readonly looks: readonly GivenLook[];
  /** The paragraphs that do not simply follow their first letter. */
  readonly directions: readonly GivenDirection[];
}

/** Characters next to each other, in the order of the text. */
export interface GivenLook {
  readonly start: number;
  readonly end: number;
  readonly marks: NonNullable<TextNode['marks']>;
}

/** A whole paragraph together with its sign. */
export interface GivenDirection {
  readonly start: number;
  readonly end: number;
  readonly direction: TextDirection;
}

/** Everybody asks again and again, and a change always comes as another object. */
const known = new WeakMap<RichText, GivenText>();

export function givenText(text: RichText): GivenText {
  const given = known.get(text) ?? written(text);
  known.set(text, given);
  return given;
}

/** Whether both look the same, which is all that a plugin and the board go by. */
export function isSameText(a: GivenText, b: GivenText): boolean {
  const lookOf = ({ looks, directions }: GivenText): string => JSON.stringify([looks, directions]);
  return a.text === b.text && lookOf(a) === lookOf(b);
}

function written({ content }: RichText): GivenText {
  const count = createListCounter();
  const starts: number[] = [];
  const looks: GivenLook[] = [];
  const directions: GivenDirection[] = [];
  let given = '';
  for (const { attrs, direction, content: nodes = [] } of content) {
    const number = count(attrs);
    if (starts.length > 0) given += '\n';
    const line = given.length;
    if (attrs !== undefined) given += signOf(attrs, number);
    starts.push(given.length);
    for (const { text, marks = [] } of nodes) {
      const start = given.length;
      given += text;
      if (marks.length > 0) looks.push({ start, end: given.length, marks });
    }
    if (direction !== undefined) directions.push({ start: line, end: given.length, direction });
  }
  return { text: given, starts, looks, directions };
}

function signOf({ list, level, checked = false }: ParagraphAttrs, number: number | null): string {
  const sign = number === null ? '-' : `${String(number)}.`;
  const box = list === 'check' ? `[${checked ? 'x' : ' '}] ` : '';
  return `${'    '.repeat(level)}${sign} ${box}`;
}
