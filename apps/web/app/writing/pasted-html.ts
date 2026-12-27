import {
  inkColors,
  linkSchema,
  listLevels,
  type InkColor,
  type Mark,
  type Paragraph,
  type ParagraphAttrs,
  type RichText,
} from '@zukumi/model';
import { marksOf } from '@zukumi/model/text';

/** As much of an element or a text as is read. */
export interface PastedNode {
  readonly nodeName: string;
  readonly nodeValue: string | null;
  readonly childNodes: Iterable<PastedNode>;
  getAttribute?(name: string): string | null;
}

interface Look {
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly strike: boolean;
  readonly color: InkColor | null;
  readonly link: string | null;
}

interface Surroundings {
  readonly look: Look;
  readonly list: ParagraphAttrs | null;
  /** Lists around the place, the inner ones further in. */
  readonly depth: number;
  /** Spaces and line breaks count as they are. */
  readonly isExact: boolean;
}

const ignored = new Set(['HEAD', 'NOSCRIPT', 'SCRIPT', 'STYLE', 'TEMPLATE', 'TITLE', '#comment']);
const blocks = new Set(
  (
    'ADDRESS ARTICLE ASIDE BLOCKQUOTE BODY DD DIV DL DT FIGCAPTION FIGURE FOOTER H1 H2 H3 H4 H5 H6 ' +
    'HEADER HR LI MAIN NAV OL P PRE SECTION TABLE TR UL'
  ).split(' '),
);
const plain: Surroundings = {
  look: { bold: false, italic: false, underline: false, strike: false, color: null, link: null },
  list: null,
  depth: 0,
  isExact: false,
};
const looks: Readonly<Record<string, Partial<Look>>> = {
  B: { bold: true },
  STRONG: { bold: true },
  I: { italic: true },
  EM: { italic: true },
  U: { underline: true },
  INS: { underline: true },
  S: { strike: true },
  STRIKE: { strike: true },
  DEL: { strike: true },
};

/**
 * Lines, lists, links and simple marks of text from other programs. Everything else stays behind:
 * fonts, sizes, foreign colours, pictures and whatever could run.
 */
export function contentOfHtml(root: PastedNode): RichText {
  const reader = new Reader();
  reader.read(root, plain);
  return { type: 'doc', content: reader.finish() };
}

class Reader {
  readonly #lines: Paragraph[] = [];
  #line: Paragraph | null = null;
  /** A break at the end of a block shows nothing, unless the line is empty. */
  #hasBreak = false;

  read(node: PastedNode, around: Surroundings): void {
    const { nodeName } = node;
    if (ignored.has(nodeName)) return;
    if (nodeName === '#text') {
      this.#readText(node.nodeValue ?? '', around);
      return;
    }
    if (nodeName === 'BR') {
      this.#breakLine(around);
      return;
    }
    const styles = stylesOf(node);
    // The sign in front of an item, which some programs write as text.
    if (styles.get('mso-list') === 'ignore') return;
    const isBlock = blocks.has(nodeName);
    if (isBlock) this.#endBlock(around);
    // Cells of a line stand side by side.
    if (nodeName === 'TD' || nodeName === 'TH') this.#readText(' ', around);
    const inside = {
      look: lookIn(node, styles, around.look),
      list: listIn(node, styles, around),
      depth: around.depth + (isList(node) ? 1 : 0),
      isExact: isExactIn(node, styles, around.isExact),
    };
    let isEmpty = true;
    for (const child of node.childNodes) {
      isEmpty = false;
      this.read(child, inside);
    }
    // Other programs put a break into a line that shall stay empty.
    if (isEmpty && nodeName === 'P' && inside.isExact) this.#breakLine(inside);
    if (isBlock) this.#endBlock(inside);
  }

  finish(): Paragraph[] {
    this.#endBlock(plain);
    return this.#lines.length > 0 ? this.#lines : [{ type: 'paragraph' }];
  }

  #readText(value: string, around: Surroundings): void {
    if (around.isExact) {
      for (const [index, line] of value.replaceAll(/\r\n?/g, '\n').split('\n').entries()) {
        if (index > 0) this.#breakLine(around);
        this.#append(line, around);
      }
      return;
    }
    const text = value.replaceAll(/[\t\n\r ]+/g, ' ');
    const before = this.#hasBreak ? undefined : this.#line?.content?.at(-1)?.text;
    const isAfterSpace = before === undefined || before.endsWith(' ');
    this.#append(isAfterSpace ? text.replace(/^ /, '') : text, around);
  }

  #append(value: string, around: Surroundings): void {
    // Many programs keep several spaces together with special ones.
    const text = value.replaceAll(/[\t\u00A0]/g, ' ');
    if (text === '') return;
    if (this.#hasBreak) this.#endLine(around);
    const marks = marksIn(around.look);
    const line = this.#open(around);
    (line.content ??= []).push({ type: 'text', text, ...(marks.length > 0 && { marks }) });
  }

  #breakLine(around: Surroundings): void {
    if (this.#hasBreak) this.#endLine(around);
    this.#hasBreak = true;
  }

  #open({ list }: Surroundings): Paragraph {
    this.#line ??= { type: 'paragraph', ...(list !== null && { attrs: list }) };
    return this.#line;
  }

  #endLine(around: Surroundings): void {
    const line = this.#open(around);
    if (!around.isExact) dropLastSpace(line);
    this.#lines.push(line);
    this.#line = null;
    this.#hasBreak = false;
  }

  #endBlock(around: Surroundings): void {
    if (this.#line !== null || this.#hasBreak) this.#endLine(around);
  }
}

function dropLastSpace(line: Paragraph): void {
  const last = line.content?.at(-1);
  if (last === undefined) return;
  last.text = last.text.replace(/ $/, '');
  if (last.text === '') line.content?.pop();
}

function stylesOf(node: PastedNode): ReadonlyMap<string, string> {
  const style = node.getAttribute?.('style') ?? '';
  return new Map(
    style
      .toLowerCase()
      .split(';')
      .map((rule) => {
        const [name = '', value = ''] = rule.split(':');
        return [name.trim(), value.trim()];
      }),
  );
}

function lookIn(node: PastedNode, styles: ReadonlyMap<string, string>, around: Look): Look {
  const weight = styles.get('font-weight');
  const slant = styles.get('font-style');
  const lines = styles.get('text-decoration') ?? styles.get('text-decoration-line');
  const color = inkOf(node.getAttribute?.('data-ink'));
  const link = node.nodeName === 'A' ? linkSchema.safeParse(node.getAttribute?.('href')) : null;
  return {
    ...around,
    ...looks[node.nodeName],
    ...(weight !== undefined && { bold: weight === 'bold' || Number(weight) >= 600 }),
    ...(slant !== undefined && { italic: slant === 'italic' || slant === 'oblique' }),
    ...(lines !== undefined && {
      underline: lines.includes('underline'),
      strike: lines.includes('line-through'),
    }),
    ...(color !== undefined && { color }),
    ...(link?.success === true && { link: link.data }),
  };
}

function marksIn({ bold, italic, underline, strike, color, link }: Look): Mark[] {
  return marksOf({
    ...(bold && { bold }),
    ...(italic && { italic }),
    // A link stands out by itself.
    ...(underline && link === null && { underline }),
    ...(strike && { strike }),
    ...(color !== null && { color }),
    ...(link !== null && { link }),
  });
}

/** Only written by this application itself. */
function inkOf(name: string | null | undefined): InkColor | undefined {
  return inkColors.find((color) => color === name);
}

function isList({ nodeName }: PastedNode): boolean {
  return nodeName === 'UL' || nodeName === 'OL';
}

function listIn(
  node: PastedNode,
  styles: ReadonlyMap<string, string>,
  { list, depth }: Surroundings,
): ParagraphAttrs | null {
  const attribute = (name: string) => node.getAttribute?.(name) ?? null;
  if (isList(node)) {
    return itemOf(node.nodeName === 'OL' ? 'number' : 'bullet', depth);
  }
  const own = attribute('data-list');
  if (own === 'bullet' || own === 'number' || own === 'check') {
    return itemOf(own, Number(attribute('data-level')), attribute('data-checked') === 'true');
  }
  // Word knows no lists in HTML and describes them in a style of its own.
  const level = /\blevel(\d)/.exec(styles.get('mso-list') ?? '')?.[1];
  if (level !== undefined) {
    return itemOf(
      /^\(?[\p{L}\d]{1,4}[.)]/u.test(signOf(node)) ? 'number' : 'bullet',
      Number(level) - 1,
    );
  }
  if (node.nodeName !== 'LI' || list === null) return list;
  const box = attribute('role') === 'checkbox' ? node : boxIn(node);
  if (box === null) return list;
  const isTicked = box.getAttribute?.('aria-checked') === 'true' || hasAttribute(box, 'checked');
  return itemOf('check', list.level, isTicked);
}

function itemOf(list: ParagraphAttrs['list'], level: number, checked = false): ParagraphAttrs {
  const own = Number.isInteger(level) ? Math.max(0, Math.min(level, listLevels - 1)) : 0;
  return { list, level: own, ...(list === 'check' && { checked }) };
}

/** A box at the beginning of an item, maybe inside of its label. Not one of an item further in. */
function boxIn(node: PastedNode): PastedNode | null {
  for (const child of node.childNodes) {
    if (child.nodeName === 'INPUT' && child.getAttribute?.('type') === 'checkbox') return child;
    if (isList(child)) return null;
    const box = boxIn(child);
    if (box !== null) return box;
  }
  return null;
}

/** What Word writes in front of an item. */
function signOf(node: PastedNode, isInside = false): string {
  const isSign = isInside || stylesOf(node).get('mso-list') === 'ignore';
  if (node.nodeName === '#text') return isSign ? (node.nodeValue ?? '').trim() : '';
  return [...node.childNodes].map((child) => signOf(child, isSign)).join('');
}

function hasAttribute(node: PastedNode, name: string): boolean {
  return (node.getAttribute?.(name) ?? null) !== null;
}

function isExactIn(
  { nodeName }: PastedNode,
  styles: ReadonlyMap<string, string>,
  isExact: boolean,
): boolean {
  const spaces = styles.get('white-space');
  return spaces === undefined ? isExact || nodeName === 'PRE' : spaces.startsWith('pre');
}
