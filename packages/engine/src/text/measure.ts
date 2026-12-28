import { tokens } from '@zukumi/design';
import { type CommonWidth, createCommonWidth } from './font-units.ts';
import type { Face } from './styled.ts';

export const BOARD_FONT = tokens.typography.board;

export interface TextMeasure {
  /** Exact width of a run. Line breaks depend on it, so it must not vary between devices. */
  width: (text: string, fontSize: number, face: Face) => number;
  /** Room the document gives the run on this device, up to one layout unit more. */
  advance: (text: string, fontSize: number, face: Face) => number;
  /** Rounds down to a distance that the document keeps without rounding it again. */
  snap: (distance: number) => number;
  /** Distance from the top of a line to its baseline. */
  baseline: (fontSize: number, lineHeight: number) => number;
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
}

const { fontWeight: REGULAR, boldWeight: BOLD } = BOARD_FONT;
const faces: Readonly<Record<Face, string>> = {
  regular: String(REGULAR),
  bold: String(BOLD),
  italic: `italic ${String(REGULAR)}`,
  bold_italic: `italic ${String(BOLD)}`,
};

export function boardFont(fontSize: number, face: Face = 'regular'): string {
  return `${faces[face]} ${String(fontSize)}px "${BOARD_FONT.fontFamily}"`;
}

/** Whole pixels, so that every browser stacks lines the same way. */
export function lineHeightOf(fontSize: number): number {
  return Math.round(fontSize * BOARD_FONT.lineHeight);
}

/** The writing field uses the same settings, otherwise its widths differ. */
export function prepareContext(
  context: Pick<
    CanvasRenderingContext2D,
    'font' | 'fontKerning' | 'textBaseline' | 'textRendering'
  >,
  fontSize: number,
  face: Face = 'regular',
): void {
  context.font = boardFont(fontSize, face);
  context.textRendering = 'geometricPrecision';
  context.fontKerning = 'normal';
  context.textBaseline = 'alphabetic';
}

/**
 * Waits for both files of the board font. Measuring before they are there yields the widths of
 * another font. Style sheets may arrive after the script, and only they declare the font.
 */
/** The part of a document that knows its fonts. */
interface FontDocument {
  readonly readyState: DocumentReadyState;
  readonly defaultView: EventTarget | null;
  readonly fonts: { load: (font: string, text: string) => Promise<readonly unknown[]> };
}

export async function loadBoardFont(document: FontDocument, face: Face = 'regular'): Promise<void> {
  if (document.readyState !== 'complete') {
    await new Promise((resolve) => {
      document.defaultView?.addEventListener('load', resolve, { once: true });
    });
  }
  const found = await document.fonts.load(boardFont(16, face), 'a\u0105');
  if (found.length < 2) throw new Error('The board font is not declared.');
}

const MOST_CACHED_WIDTHS = 20_000;
/** Steps per pixel in which most browsers keep distances in the document. */
const LAYOUT_UNITS = 64;
/** The other steps in use. Whoever has them does not round baselines in advance. */
const FINER_FOR_THIRDS = 60;

/**
 * Measures in the browser, for the current pixel ratio. The host must be in the document and free
 * of transforms.
 */
export function createBrowserMeasure(host: HTMLElement, pixelRatio: number): TextMeasure {
  const context = createContext(host.ownerDocument);
  const fontScale = findFontScale(host, context, pixelRatio);
  const roundsUp = findRounding(host, context, fontScale);
  const hasSixtieths = keepsSixtieths(host);
  const unitsPerPixel = hasSixtieths ? FINER_FOR_THIRDS : LAYOUT_UNITS * fontScale;
  const widths = new Map<string, number>();
  const baselines = new Map<string, number>();

  // Not scaled from one size: other fonts than the board font space small text more widely.
  function shownWidth(text: string, fontSize: number, face: Face): number {
    if (widths.size >= MOST_CACHED_WIDTHS) widths.clear();
    return remember(widths, `${face} ${String(fontSize)} ${text}`, () => {
      prepareContext(context, fontSize * fontScale, face);
      return context.measureText(text).width / fontScale;
    });
  }

  const commonWidthOf = (face: Face): CommonWidth =>
    createCommonWidth((text, fontSize) => shownWidth(text, fontSize, face));
  const commonWidths: Readonly<Record<Face, CommonWidth>> = {
    regular: commonWidthOf('regular'),
    bold: commonWidthOf('bold'),
    italic: commonWidthOf('italic'),
    bold_italic: commonWidthOf('bold_italic'),
  };

  return {
    fontScale,
    width: (text, fontSize, face) =>
      commonWidths[face](text, fontSize) ?? shownWidth(text, fontSize, face),
    advance(text, fontSize, face) {
      const exact = shownWidth(text, fontSize, face);
      return roundsUp ? Math.ceil(exact * unitsPerPixel) / unitsPerPixel : exact;
    },
    snap: (distance) => Math.floor(distance * unitsPerPixel) / unitsPerPixel,
    baseline(fontSize, lineHeight) {
      return remember(baselines, `${String(fontSize)} ${String(lineHeight)}`, () => {
        // Reported distances can lie a hair beside their step, which decides at half pixels.
        const reported = measureBaseline(host, fontSize, lineHeight);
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

function findFontScale(
  host: HTMLElement,
  context: CanvasRenderingContext2D,
  pixelRatio: number,
): number {
  const fontSize = 14;
  const sample = '\u{1F600}';
  const shown = widthInDocument(host, sample, fontSize);
  const differenceAt = (scale: number): number => {
    prepareContext(context, fontSize * scale);
    return Math.abs(context.measureText(sample).width / scale - shown);
  };
  return differenceAt(pixelRatio) < differenceAt(1) ? pixelRatio : 1;
}

/** Whether the document gives a run whole layout units, or exactly the width of its text. */
function findRounding(
  host: HTMLElement,
  context: CanvasRenderingContext2D,
  fontScale: number,
): boolean {
  const fontSize = 18;
  prepareContext(context, fontSize * fontScale);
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
function measureBaseline(host: HTMLElement, fontSize: number, lineHeight: number): number {
  const { element, remove } = attachLine(host, fontSize, lineHeight);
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
): { element: HTMLElement; remove: () => void } {
  const element = host.ownerDocument.createElement('div');
  element.style.cssText =
    'position:absolute;top:0;left:0;visibility:hidden;white-space:pre;text-rendering:geometricPrecision';
  element.style.font = boardFont(fontSize);
  element.style.lineHeight = `${String(lineHeight)}px`;
  host.append(element);
  return {
    element,
    remove: () => {
      element.remove();
    },
  };
}
