import type { GlyphFace } from '@zukumi/design/glyphs';
import type { AnyInk } from '@zukumi/model';
import type { ColorName, LaidOutText } from '../../kinds/draw-item.ts';
import { inkWithin } from '../../kinds/ink-name.ts';
import { graphemes, hasRightToLeft } from '../../text/characters.ts';
import { textRules } from '../../text/draw.ts';
import type { TextLine } from '../../text/layout.ts';
import { sizeOfRun, type StyledRun } from '../../text/styled.ts';
import type { Letter } from './lettering.ts';
import { decimal } from './pdf-file.ts';
import { operator, type PdfPicture, type Resources } from './resources.ts';

/** A piece of a line that the board font cannot write, for example Arabic letters or emoji. */
export interface TextSnippet {
  readonly text: string;
  readonly line: TextLine;
  /** Of characters without a size of their own. */
  readonly fontSize: number;
  /** Of the line. */
  readonly width: number;
  readonly color: ColorName;
}

export interface TextPicture {
  readonly picture: PdfPicture;
  /** Free room around the line, because some letters reach beyond it. */
  readonly margin: number;
}

export interface TextTools {
  /** In em, with the distances between the letters that belong together. */
  widthOf: (characters: string, face: GlyphFace) => number;
  drawSnippet: (snippet: TextSnippet) => TextPicture;
}

/** Where a line stands, in units of its text box. */
export interface LinePlace {
  readonly text: LaidOutText;
  readonly line: TextLine;
  readonly top: number;
  readonly baseline: number;
  readonly color: ColorName;
}

const LONGEST_MEANING = 256;

type Fill = (color: ColorName) => string;

/** A part of a line in one look that either the board font can write, or nobody but the browser. */
interface Piece {
  readonly start: number;
  readonly end: number;
  readonly content: string;
  readonly look: StyledRun;
  readonly x: number;
  readonly width: number;
  readonly isWritten: boolean;
}

/** Writes lines so that they stay text: people can select, search and copy them. */
export class LinePainter {
  readonly #resources: Resources;
  readonly #tools: TextTools;
  readonly #fill: Fill;
  readonly #widths = new Map<string, number>();

  constructor(resources: Resources, tools: TextTools, fill: Fill) {
    this.#resources = resources;
    this.#tools = tools;
    this.#fill = fill;
  }

  async paint(place: LinePlace): Promise<string[]> {
    const { text, line } = place;
    const content = (text.paragraphs[line.paragraph] ?? '').slice(line.start, line.end);
    if (content.trim() === '') return [];
    if (line.direction === 'rtl' || hasRightToLeft(content)) return this.#paintAsPicture(place);
    const operators: string[] = [];
    for (const piece of this.#piecesOf(place)) {
      const { look, isWritten } = piece;
      operators.push(this.#fill(colorOf(look, place.color)));
      operators.push(
        ...(isWritten ? this.#write(piece, place) : await this.#paintPiece(piece, place)),
      );
      operators.push(...rulesOf(piece, place));
    }
    return operators;
  }

  /** Letters in the board font, also for the numbers and points of a list. */
  writeAt(
    content: string,
    face: GlyphFace,
    { x, y, fontSize }: { readonly x: number; readonly y: number; readonly fontSize: number },
  ): string[] {
    const operators = ['BT', operator('Tm', fontSize, 0, 0, -fontSize, x, y)];
    let font: string | null = null;
    let row = '';
    const endRow = (): void => {
      if (row !== '') operators.push(`[${row}] TJ`);
      row = '';
    };
    const characters = Array.from(content);
    characters.forEach((character, index) => {
      const letter = this.#resources.lettering.letter(face, character);
      if (letter === null) return;
      if (letter.font !== font) {
        endRow();
        font = letter.font;
        operators.push(operator('Tf', `/${font}`, 1));
      }
      const gap = this.#gapAfter(character, characters[index + 1], letter, face);
      row += `<${codeOf(letter)}>${Math.abs(gap) < 1e-4 ? '' : decimal(-1000 * gap)}`;
    });
    endRow();
    return [...operators, 'ET'];
  }

  #write({ content, look, x }: Piece, { text, baseline }: LinePlace): string[] {
    return this.writeAt(content, look.face, {
      ...{ x, y: baseline },
      fontSize: sizeOfRun(look, text.layout.fontSize),
    });
  }

  /** What is missing or too much between two letters, in em. */
  #gapAfter(
    character: string,
    next: string | undefined,
    { advance }: Letter,
    face: GlyphFace,
  ): number {
    if (next === undefined || !this.#isWritten(next, face)) return 0;
    const pair = this.#widthOf(character + next, face) - this.#widthOf(next, face);
    return pair - advance;
  }

  #widthOf(characters: string, face: GlyphFace): number {
    const key = `${face} ${characters}`;
    const known = this.#widths.get(key);
    if (known !== undefined) return known;
    const width = this.#tools.widthOf(characters, face);
    this.#widths.set(key, width);
    return width;
  }

  #isWritten(grapheme: string, face: GlyphFace): boolean {
    return Array.from(grapheme).every(
      (character) => this.#resources.lettering.letter(face, character) !== null,
    );
  }

  #piecesOf({ text, line }: LinePlace): Piece[] {
    const paragraph = text.paragraphs[line.paragraph] ?? '';
    const pieces: Piece[] = [];
    let x = line.inset;
    for (const part of line.parts) {
      if (part.start >= line.end) continue;
      // Emoji look the same in every face, and the layout has measured them in the regular one.
      const look: StyledRun = part.isPicture ? { ...part.look, face: 'regular' } : part.look;
      const fontSize = sizeOfRun(look, text.layout.fontSize);
      const end = Math.min(part.end, line.end);
      let start = part.start;
      let pieceX = x + part.inset;
      for (const content of this.#splitByFont(paragraph.slice(start, end), look.face)) {
        const width =
          content.text.length === end - part.start
            ? part.width - 2 * part.inset
            : this.#widthOf(content.text, look.face) * fontSize;
        pieces.push({
          start,
          end: start + content.text.length,
          content: content.text,
          look,
          x: pieceX,
          width,
          isWritten: content.isWritten,
        });
        start += content.text.length;
        pieceX += width;
      }
      x += part.width;
    }
    return line.hyphen ? [...pieces.slice(0, -1), ...pieces.slice(-1).map(withHyphen)] : pieces;
  }

  /** Whole words and spaces stay together as long as the board font has their letters. */
  #splitByFont(text: string, face: GlyphFace): { text: string; isWritten: boolean }[] {
    const pieces: { text: string; isWritten: boolean }[] = [];
    for (const grapheme of graphemes(text)) {
      const isWritten = this.#isWritten(grapheme, face);
      const last = pieces.at(-1);
      if (last?.isWritten === isWritten) last.text += grapheme;
      else pieces.push({ text: grapheme, isWritten });
    }
    return pieces;
  }

  async #paintPiece(
    { start, end, content, look, x, width }: Piece,
    place: LinePlace,
  ): Promise<string[]> {
    const { line } = place;
    const part = { start, end, look: withoutRules(look), isPicture: false, inset: 0, width };
    const snippet = { ...line, start, end, next: end, hyphen: false, marker: null, inset: 0 };
    return [
      ...(await this.#paintSnippet({ ...snippet, width, parts: [part], pictures: [] }, x, place)),
      ...this.#layUnseen(graphemes(content), { x, width, step: 1 }, place, look),
    ];
  }

  /**
   * The order of the letters in a line with Arabic or Hebrew is left to the browser. The whole line
   * is one piece of text, because programs would turn around the order of single letters.
   */
  async #paintAsPicture(place: LinePlace): Promise<string[]> {
    const { text, line } = place;
    const content = (text.paragraphs[line.paragraph] ?? '').slice(line.start, line.end);
    const isRightToLeft = line.direction === 'rtl';
    const x = isRightToLeft ? text.boxWidth - line.inset : line.inset;
    const step = isRightToLeft ? -1 : 1;
    return [
      ...(await this.#paintSnippet({ ...line, marker: null }, 0, place, text.boxWidth)),
      ...this.#layUnseen(chunksOf(content), { x, width: line.width, step }, place),
    ];
  }

  async #paintSnippet(
    line: TextLine,
    x: number,
    { text, color, top }: LinePlace,
    width = line.width,
  ): Promise<string[]> {
    const { picture, margin } = this.#tools.drawSnippet({
      text: text.paragraphs[line.paragraph] ?? '',
      line: { ...line, paragraph: 0, top: 0 },
      fontSize: text.layout.fontSize,
      width,
      color,
    });
    const name = await this.#resources.addPicture(picture);
    const size = { width: width + 2 * margin, height: line.height + 2 * margin };
    return paintPicture(name, { x: x - margin, y: top - margin, ...size });
  }

  /** Equal places for pieces of text, so that a selection covers what people see. */
  #layUnseen(
    pieces: readonly string[],
    { x, width, step }: { x: number; width: number; step: 1 | -1 },
    { text, baseline }: LinePlace,
    look: Pick<StyledRun, 'share'> = {},
  ): string[] {
    const fontSize = sizeOfRun(look, text.layout.fontSize);
    const room = width / pieces.length;
    const first = step === 1 ? x : x - room;
    const operators = pieces.flatMap((piece, index) => {
      const { font, code } = this.#resources.lettering.unseen(piece);
      return [
        operator('Tf', `/${font}`, 1),
        operator('Tm', room, 0, 0, -fontSize, first + step * index * room, baseline),
        `<${codeOf({ code })}> Tj`,
      ];
    });
    return ['BT', ...operators, 'ET'];
  }
}

/** Pictures stand upside down in this format, and are one unit wide and high. */
export function paintPicture(
  name: string,
  { x, y, width, height }: { x: number; y: number; width: number; height: number },
): string[] {
  return ['q', operator('cm', width, 0, 0, -height, x, y + height), `/${name} Do`, 'Q'];
}

/** One code may stand for no more than 256 units of text. */
function chunksOf(text: string): string[] {
  const chunks: string[] = [''];
  for (const grapheme of graphemes(text)) {
    const last = chunks.at(-1) ?? '';
    if (last.length + grapheme.length > LONGEST_MEANING) chunks.push(grapheme);
    else chunks[chunks.length - 1] = last + grapheme;
  }
  return chunks;
}

function colorOf({ color }: { readonly color: AnyInk | null }, text: ColorName): ColorName {
  return color === null ? text : inkWithin(text, color);
}

function rulesOf({ look, x, width }: Piece, { text, baseline }: LinePlace): string[] {
  const fontSize = sizeOfRun(look, text.layout.fontSize);
  const { thickness, underline, strike } = textRules;
  return [
    ...(look.underline || look.href !== null ? [underline] : []),
    ...(look.strike ? [strike] : []),
  ].flatMap((top) => [
    operator('re', x, baseline + top * fontSize, width, thickness * fontSize),
    'f',
  ]);
}

function withoutRules(look: StyledRun): StyledRun {
  return { ...look, underline: false, strike: false, href: null };
}

function withHyphen(piece: Piece): Piece {
  return { ...piece, content: `${piece.content}-` };
}

function codeOf({ code }: Pick<Letter, 'code'>): string {
  return code.toString(16).padStart(2, '0');
}
