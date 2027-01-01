import { tokens } from '@zukumi/design';
import { type CommonWidth, createCommonWidth } from './font-units.ts';
import { scaledPieces } from './scaled-pieces.ts';
import type { Face } from './styled.ts';

export const BOARD_FONT = tokens.typography.board;
export const CODE_FONT = tokens.typography.code;

/**
 * For letters the family does not have. The font of the system goes with it in every script. Without
 * it, browsers take one with serifs, or one that gives Cyrillic letters the width of Japanese ones.
 */
export function fontStack(family: string): string {
  return `${family}, system-ui, sans-serif`;
}

export interface TextMeasure {
  /** Exact width of a run. Line breaks depend on it, so it must not vary between devices. */
  width: (text: string, fontSize: number, face: Face) => number;
  /** Room the document gives the run on this device, up to one layout unit more. */
  advance: (text: string, fontSize: number, face: Face) => number;
  /** Rounds down to a distance that the document keeps without rounding it again. */
  snap: (distance: number) => number;
  /** Distance from the top of a line to its baseline, where the font of the face puts it. */
  baseline: (fontSize: number, lineHeight: number, face?: Face) => number;
  /**
   * Whether the document puts a baseline on a whole device pixel before the text is moved and
   * scaled. Otherwise it is rounded only where the text appears.
   */
  readonly hasWholeBaselines: boolean;
  /**
   * Font pixels per CSS pixel. Some browsers lay out the document in device pixels, and small
   * emoji then have another width than at the size in CSS pixels.
   */
  readonly fontScale: number;
  /**
   * The same for everything but emoji. The font of the system spaces its letters by their size, and
   * some browsers go by the size in CSS pixels even if they lay out in device pixels.
   */
  readonly letterScale: number;
  /** Of what is written on the board. */
  readonly language: string;
}

const { fontWeight: REGULAR, boldWeight: BOLD } = BOARD_FONT;
const faces: Readonly<Record<Face, string>> = {
  regular: String(REGULAR),
  bold: String(BOLD),
  italic: `italic ${String(REGULAR)}`,
  bold_italic: `italic ${String(BOLD)}`,
  mono: String(CODE_FONT.fontWeight),
};

export function familyOf(face: Face): string {
  // Every system has letters of equal width, and about as wide.
  if (face === 'mono') return `${CODE_FONT.fontFamily}, ui-monospace, monospace`;
  return fontStack(BOARD_FONT.fontFamily);
}

export function boardFont(fontSize: number, face: Face = 'regular'): string {
  return `${faces[face]} ${String(fontSize)}px ${familyOf(face)}`;
}

/** Whole pixels, so that every browser stacks lines the same way. */
export function lineHeightOf(fontSize: number): number {
  return Math.round(fontSize * BOARD_FONT.lineHeight);
}

type FontPencil = Pick<
  CanvasRenderingContext2D,
  'font' | 'fontKerning' | 'textBaseline' | 'textRendering'
> & {
  /** Missing in the types and in older browsers, which take the language of the system. */
  lang?: string;
};

/**
 * The writing field uses the same settings, otherwise its widths differ. Chinese and Japanese share
 * characters that look different, and only the language tells which ones are meant.
 */
export function prepareContext(
  context: FontPencil,
  language: string,
  fontSize: number,
  face: Face = 'regular',
): void {
  if (context.lang !== language) context.lang = language;
  context.font = boardFont(fontSize, face);
  context.textRendering = 'geometricPrecision';
  context.fontKerning = 'normal';
  context.textBaseline = 'alphabetic';
}

/** One letter of every file. */
const usualSample = 'a\u0105';
const samples: Partial<Record<Face, string>> = { mono: 'aąж' };

/** The part of a document that knows its fonts. */
interface FontDocument {
  readonly readyState: DocumentReadyState;
  readonly defaultView: EventTarget | null;
  readonly fonts: { load: (font: string, text: string) => Promise<readonly unknown[]> };
}

/**
 * Waits for the files of a font on the board. Measuring before they are there yields the widths of
 * another font. Style sheets may arrive after the script, and only they declare the font.
 */
export async function loadBoardFont(document: FontDocument, face: Face = 'regular'): Promise<void> {
  if (document.readyState !== 'complete') {
    await new Promise((resolve) => {
      document.defaultView?.addEventListener('load', resolve, { once: true });
    });
  }
  const sample = samples[face] ?? usualSample;
  const found = await document.fonts.load(boardFont(16, face), sample);
  if (found.length < sample.length) throw new Error('The board font is not declared.');
}

const MOST_CACHED_WIDTHS = 20_000;
/** Steps per pixel in which most browsers keep distances in the document. */
const LAYOUT_UNITS = 64;
/** The other steps in use. Whoever has them does not round baselines in advance. */
const FINER_FOR_THIRDS = 60;

/**
 * Some browsers remember how the font of the system spaces its letters by the size in device pixels,
 * for the document and the canvas together. The canvas then gets what small text in the document has
 * left there, or the other way round. A size that differs by this factor has an entry of its own.
 * Between whole pixel ratios it would do harm: letters are then drawn a different part of a pixel off.
 */
const OWN_SIZE = 1.002;

/**
 * Measures in the browser, for the current pixel ratio. The host must be in the document and free
 * of transforms.
 */
export function createBrowserMeasure(
  host: HTMLElement,
  pixelRatio: number,
  language: string,
): BrowserMeasure {
  const context = createContext(host.ownerDocument);
  const scaleFor = (sample: string, sizes: readonly number[]): number =>
    findScale(host, context, { language, pixelRatio, sample, sizes });
  const fontScale = scaleFor('\u{1F600}', [14]);
  // Cyrillic, which the board font does not have.
  const sizeOfLetters = scaleFor('\u{416}', [14, 20]);
  const needsOwnSize = sizeOfLetters !== fontScale && Number.isInteger(pixelRatio);
  const letterScale = needsOwnSize ? sizeOfLetters * OWN_SIZE : sizeOfLetters;
  const roundsUp = findRounding(host, context, language, fontScale);
  const hasSixtieths = keepsSixtieths(host);
  const habits = { fontScale, letterScale, roundsUp, hasSixtieths, language };
  const measure = createMeasure(context, habits, (fontSize, lineHeight, face) =>
    measureBaseline(host, fontSize, lineHeight, face),
  );
  return { ...measure, habits };
}

/** How a browser lays out text in a document. */
export interface LayoutHabits {
  readonly fontScale: number;
  readonly letterScale: number;
  /** Whether a run gets whole layout units. */
  readonly roundsUp: boolean;
  readonly hasSixtieths: boolean;
  readonly language: string;
}

export interface BrowserMeasure extends TextMeasure {
  readonly habits: LayoutHabits;
}

/** The same measure without a document, as long as somebody knows what a document would do. */
export function createMeasure(
  context: FontPencil & { readonly measureText: (text: string) => Pick<TextMetrics, 'width'> },
  { fontScale, letterScale, roundsUp, hasSixtieths, language }: LayoutHabits,
  baselineOf: (fontSize: number, lineHeight: number, face: Face) => number,
): TextMeasure {
  const unitsPerPixel = hasSixtieths ? FINER_FOR_THIRDS : LAYOUT_UNITS * fontScale;
  const widths = new Map<string, number>();
  const baselines = new Map<string, number>();

  // Not scaled from one size: other fonts than the board font space small text more widely.
  function shownWidth(text: string, fontSize: number, face: Face): number {
    if (widths.size >= MOST_CACHED_WIDTHS) widths.clear();
    return remember(widths, `${face} ${String(fontSize)} ${text}`, () => {
      // Their order does not matter for the sum.
      const pieces = scaledPieces(text, 'ltr', { fontScale, letterScale });
      return pieces.reduce((sum, piece) => {
        prepareContext(context, language, fontSize * piece.scale, face);
        return sum + context.measureText(piece.text).width / piece.scale;
      }, 0);
    });
  }

  const commonWidthOf = (face: Face): CommonWidth =>
    createCommonWidth((text, fontSize) => shownWidth(text, fontSize, face));
  const commonWidths: Readonly<Record<Face, CommonWidth>> = {
    regular: commonWidthOf('regular'),
    bold: commonWidthOf('bold'),
    italic: commonWidthOf('italic'),
    bold_italic: commonWidthOf('bold_italic'),
    mono: commonWidthOf('mono'),
  };

  return {
    fontScale,
    letterScale,
    language,
    width: (text, fontSize, face) =>
      commonWidths[face](text, fontSize) ?? shownWidth(text, fontSize, face),
    advance(text, fontSize, face) {
      const exact = shownWidth(text, fontSize, face);
      return roundsUp ? Math.ceil(exact * unitsPerPixel) / unitsPerPixel : exact;
    },
    snap: (distance) => Math.floor(distance * unitsPerPixel) / unitsPerPixel,
    baseline(fontSize, lineHeight, face = 'regular') {
      return remember(baselines, `${face} ${String(fontSize)} ${String(lineHeight)}`, () => {
        // Reported distances can lie a hair beside their step, which decides at half pixels.
        const reported = baselineOf(fontSize, lineHeight, face);
        return Math.round(reported * unitsPerPixel) / unitsPerPixel;
      });
    },
    hasWholeBaselines: !hasSixtieths,
  };
}

function remember(known: Map<string, number>, key: string, measure: () => number): number {
  const value = known.get(key) ?? measure();
  known.set(key, value);
  return value;
}

interface ScaleSample {
  readonly language: string;
  readonly pixelRatio: number;
  readonly sample: string;
  readonly sizes: readonly number[];
}

/** Whether the document gives the sample its width at the size in device pixels or in CSS pixels. */
function findScale(
  host: HTMLElement,
  context: CanvasRenderingContext2D,
  { language, pixelRatio, sample, sizes }: ScaleSample,
): number {
  const shown = sizes.map((fontSize) => ({
    fontSize,
    width: widthInDocument(host, sample, fontSize),
  }));
  const differenceAt = (scale: number): number =>
    shown.reduce((sum, { fontSize, width }) => {
      prepareContext(context, language, fontSize * scale);
      return sum + Math.abs(context.measureText(sample).width / scale - width);
    }, 0);
  return differenceAt(pixelRatio) < differenceAt(1) ? pixelRatio : 1;
}

/** Whether the document gives a run whole layout units, or exactly the width of its text. */
function findRounding(
  host: HTMLElement,
  context: CanvasRenderingContext2D,
  language: string,
  fontScale: number,
): boolean {
  const fontSize = 18;
  prepareContext(context, language, fontSize * fontScale);
  // One sample may happen to fill whole units.
  const added = ['a', 'Uhr', 'Regal'].map(
    (sample) =>
      widthInDocument(host, sample, fontSize) * fontScale - context.measureText(sample).width,
  );
  return Math.max(...added) > 0.1 / LAYOUT_UNITS;
}

function keepsSixtieths(host: HTMLElement): boolean {
  const step = 1 / FINER_FOR_THIRDS;
  const element = host.ownerDocument.createElement('div');
  element.style.cssText = `position:absolute;visibility:hidden;width:${String(step)}px`;
  host.append(element);
  const { width } = element.getBoundingClientRect();
  element.remove();
  // Browsers with other steps make it shorter.
  return Math.abs(width - step) < 0.0001;
}

function widthInDocument(host: HTMLElement, text: string, fontSize: number): number {
  const { element, remove } = attachLine(host, fontSize, lineHeightOf(fontSize));
  // The line itself is a block, and blocks have rounded widths in every browser.
  const run = host.ownerDocument.createElement('span');
  run.textContent = text;
  element.append(run);
  const { width } = run.getBoundingClientRect();
  remove();
  return width;
}

function createContext(document: Document): CanvasRenderingContext2D {
  const context = document.createElement('canvas').getContext('2d');
  if (context === null) throw new Error('No canvas context for measuring text.');
  return context;
}

/** Browsers round font metrics differently, so only the document itself knows its baseline. */
function measureBaseline(
  host: HTMLElement,
  fontSize: number,
  lineHeight: number,
  face: Face,
): number {
  const { element, remove } = attachLine(host, fontSize, lineHeight, face);
  const mark = host.ownerDocument.createElement('span');
  mark.style.cssText = 'display:inline-block;width:0;height:0';
  element.append('x', mark);
  const baseline = mark.getBoundingClientRect().bottom - element.getBoundingClientRect().top;
  remove();
  return baseline;
}

function attachLine(
  host: HTMLElement,
  fontSize: number,
  lineHeight: number,
  face: Face = 'regular',
): { element: HTMLElement; remove: () => void } {
  const element = host.ownerDocument.createElement('div');
  element.style.cssText =
    'position:absolute;top:0;left:0;visibility:hidden;white-space:pre;text-rendering:geometricPrecision';
  element.style.font = boardFont(fontSize, face);
  element.style.lineHeight = `${String(lineHeight)}px`;
  host.append(element);
  return {
    element,
    remove: () => {
      element.remove();
    },
  };
}
