import { tokens } from '@zukumi/design';
import type { GlyphFace, GlyphOutline, Glyphs } from '@zukumi/design/glyphs';
import { array, decimal, dictionary, type PdfFile, type Ref, utf16 } from './pdf-file.ts';
import { range } from '../../range.ts';

/** One character within a font of the document. */
export interface Letter {
  readonly font: string;
  readonly code: number;
  /** In em. */
  readonly advance: number;
}

interface Font {
  readonly name: string;
  readonly face: GlyphFace;
  /** What each code stands for, beginning with one. */
  readonly texts: string[];
  readonly outlines: GlyphOutline[];
}

/** A code is one byte, and zero is not used. */
const MOST_CODES = 255;
const UNITS_PER_EM = 1000;
/** Around all outlines of the font. */
const FONT_BOX = [-200, -300, 1500, 1100];
const ASCENT = 950;
const DESCENT = -250;
const weights: Readonly<Record<GlyphFace, number>> = {
  regular: 450,
  bold: 700,
  italic: 450,
  bold_italic: 700,
  mono: 400,
};
/** Flags of a font: all letters equally wide, letters of a usual alphabet, and italic. */
const EQUALLY_WIDE = 1;
const USUAL_LETTERS = 32;
const ITALIC = 64;
const NOTHING: GlyphOutline = [UNITS_PER_EM, ''];

/**
 * The letters of a document as outlines, so that it looks the same everywhere. Only what is used gets
 * into the file. Every code knows its characters, so people can search, select and copy the text.
 */
export class Lettering {
  readonly #faces: ReadonlyMap<GlyphFace, Glyphs>;
  readonly #fonts: Font[] = [];
  readonly #letters = new Map<string, Letter>();

  constructor(faces: ReadonlyMap<GlyphFace, Glyphs>) {
    this.#faces = faces;
  }

  /** Null for a character that the board font does not have. */
  letter(face: GlyphFace, character: string): Letter | null {
    const outline = this.#faces.get(face)?.[character];
    return outline === undefined ? null : this.#use(face, character, outline);
  }

  /** As wide as high and not to be seen. It lies where a picture shows the characters. */
  unseen(characters: string): Letter {
    return this.#use('regular', characters, NOTHING);
  }

  #use(face: GlyphFace, text: string, outline: GlyphOutline): Letter {
    const key = `${face} ${outline === NOTHING ? 'unseen' : 'seen'} ${text}`;
    const known = this.#letters.get(key);
    if (known !== undefined) return known;
    const font = this.#fontFor(face);
    font.texts.push(text);
    font.outlines.push(outline);
    const letter = {
      font: font.name,
      code: font.texts.length,
      advance: outline[0] / UNITS_PER_EM,
    };
    this.#letters.set(key, letter);
    return letter;
  }

  #fontFor(face: GlyphFace): Font {
    const last = this.#fonts.findLast((font) => font.face === face);
    if (last !== undefined && last.texts.length < MOST_CODES) return last;
    const font = { name: `F${String(this.#fonts.length + 1)}`, face, texts: [], outlines: [] };
    this.#fonts.push(font);
    return font;
  }

  /** Fonts by the names that the pages use. */
  async addTo(file: PdfFile): Promise<string> {
    const refs: Record<string, Ref> = {};
    for (const font of this.#fonts) refs[font.name] = await addFont(file, font);
    return dictionary(refs);
  }
}

async function addFont(file: PdfFile, { name, face, texts, outlines }: Font): Promise<Ref> {
  const shapes: Record<string, Ref> = {};
  for (const [index, outline] of outlines.entries()) {
    shapes[nameOf(index)] = await file.addStream({}, shapeOf(outline));
  }
  const isItalic = face.endsWith('italic');
  const isMono = face === 'mono';
  const { fontFamily } = isMono ? tokens.typography.code : tokens.typography.board;
  const descriptor = dictionary({
    Type: '/FontDescriptor',
    FontName: `/${fontFamily.replaceAll(' ', '')}-${face.replace('_', '-')}-${name}`,
    FontFamily: `(${fontFamily})`,
    FontWeight: weights[face],
    Flags: USUAL_LETTERS + (isItalic ? ITALIC : 0) + (isMono ? EQUALLY_WIDE : 0),
    FontBBox: array(FONT_BOX),
    ItalicAngle: isItalic ? -12 : 0,
    Ascent: ASCENT,
    Descent: DESCENT,
    CapHeight: 700,
    StemV: 80,
  });
  return file.add(
    dictionary({
      Type: '/Font',
      Subtype: '/Type3',
      FontBBox: array(FONT_BOX),
      FontMatrix: '[0.001 0 0 0.001 0 0]',
      CharProcs: dictionary(shapes),
      Encoding: dictionary({
        Type: '/Encoding',
        Differences: array([1, ...range(outlines.length).map((index) => `/${nameOf(index)}`)]),
      }),
      FirstChar: 1,
      LastChar: outlines.length,
      Widths: array(outlines.map(([advance]) => advance)),
      Resources: '<< >>',
      FontDescriptor: file.add(descriptor),
      ToUnicode: await file.addStream({}, meaningOf(texts)),
    }),
  );
}

function nameOf(index: number): string {
  return `g${String(index + 1)}`;
}

/** Without a colour of its own, so that it takes the one of the text. */
function shapeOf([advance, outline]: GlyphOutline): string {
  const numbers = (outline.match(/-?\d+/g) ?? []).map(Number);
  const pairs = range(numbers.length / 2);
  const xs = pairs.map((index) => numbers[2 * index] ?? 0);
  const ys = pairs.map((index) => numbers[2 * index + 1] ?? 0);
  const box =
    numbers.length === 0 ? [0, DESCENT, advance, ASCENT] : [min(xs), min(ys), max(xs), max(ys)];
  const size = `${[advance, 0, ...box].map(decimal).join(' ')} d1`;
  return outline === '' ? size : `${size}\n${curvesOf(outline)}\nf`;
}

const min = (values: readonly number[]): number => Math.min(...values);
const max = (values: readonly number[]): number => Math.max(...values);

/** The format only knows curves with two points beside the line, the font has one. */
function curvesOf(outline: string): string {
  let place: Place = [0, 0];
  const commands: string[] = [];
  for (const [, command = '', list = ''] of outline.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
    if (command === 'Z') {
      commands.push('h');
      continue;
    }
    const { parts, to } = drawn(command, place, list.split(' ').map(Number));
    commands.push(parts.map((part) => (typeof part === 'number' ? decimal(part) : part)).join(' '));
    place = to;
  }
  return commands.join('\n');
}

type Place = readonly [x: number, y: number];

function drawn(
  command: string,
  [x, y]: Place,
  [a = 0, b = 0, c = 0, d = 0]: readonly number[],
): { readonly parts: readonly (number | string)[]; readonly to: Place } {
  if (command !== 'Q') return { parts: [a, b, command === 'M' ? 'm' : 'l'], to: [a, b] };
  return { parts: [...towards(x, y, a, b), ...towards(c, d, a, b), c, d, 'c'], to: [c, d] };
}

function towards(x: number, y: number, a: number, b: number): [number, number] {
  return [x + (2 / 3) * (a - x), y + (2 / 3) * (b - y)];
}

/** The most entries that one block may have. */
const MOST_IN_BLOCK = 100;

/** Tells programs which characters the codes stand for. */
function meaningOf(texts: readonly string[]): string {
  const entries = texts.map(
    (text, index) => `<${(index + 1).toString(16).padStart(2, '0')}> <${utf16(text)}>`,
  );
  const blocks = range(Math.ceil(entries.length / MOST_IN_BLOCK)).map((block) =>
    entries.slice(block * MOST_IN_BLOCK, (block + 1) * MOST_IN_BLOCK),
  );
  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Meaning def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<00> <FF>',
    'endcodespacerange',
    ...blocks.flatMap((block) => [`${String(block.length)} beginbfchar`, ...block, 'endbfchar']),
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n');
}
