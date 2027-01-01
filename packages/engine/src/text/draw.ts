import type { AnyInk, PathCommand, Point, TextDirection } from '@zukumi/model';
import { pathData, roundedPath } from '../kinds/paths.ts';
import type { Pencil } from '../render/pencil.ts';
import { hasRightToLeft } from './characters.ts';
import type { PlacedPart, TextLayout, TextLine } from './layout.ts';
import type { ListMarker } from './lists.ts';
import { BOARD_FONT, prepareContext, type TextMeasure } from './measure.ts';
import { scaledPieces } from './scaled-pieces.ts';
import { type Face, sizeOfRun, type StyledRun } from './styled.ts';

/** What drawing a text needs of a canvas. */
export type TextPencil = Pick<
  Pencil,
  | 'direction'
  | 'fillRect'
  | 'fillStyle'
  | 'fillText'
  | 'font'
  | 'fontKerning'
  | 'lang'
  | 'lineCap'
  | 'lineJoin'
  | 'lineWidth'
  | 'restore'
  | 'save'
  | 'scale'
  | 'stroke'
  | 'strokeStyle'
  | 'textBaseline'
  | 'textRendering'
  | 'translate'
>;

export interface TextSurface {
  readonly boxWidth: number;
  readonly pixelRatio: number;
  readonly measure: TextMeasure;
  /** Value of a colour that a person has chosen for some of the characters. */
  readonly inkOf: (color: AnyInk) => string;
  /** Without letters only the lines at them and the markers of lists appear. */
  readonly hasLetters: boolean;
}

const UNDERLINE_WIDTH = Number.parseFloat(BOARD_FONT.underlineWidth);
/** Middle of the line through a text above the baseline, in em. */
const STRIKE_HEIGHT = 0.26;

/** Lines below and through a text, in em: their upper edges from the baseline downwards. */
export const textRules = {
  thickness: UNDERLINE_WIDTH,
  underline: Number.parseFloat(BOARD_FONT.underlineOffset),
  strike: -(STRIKE_HEIGHT + UNDERLINE_WIDTH / 2),
} as const;

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** Outlines of a box to tick, in em, from the left end of the baseline. */
export const checkPaths = {
  lineWidth: 0.08,
  box: roundedPath({ x: 0.04, y: -0.76, width: 0.82, height: 0.82 }, 0.1),
  tick: [
    ['M', 0.24, -0.34],
    ['L', 0.39, -0.19],
    ['L', 0.67, -0.51],
  ],
} as const satisfies {
  lineWidth: number;
  box: readonly PathCommand[];
  tick: readonly PathCommand[];
};

/**
 * Draws every line of a laid out text in the current colour. The origin of the context is the top
 * left corner of the text box, its scale is the zoom level times the pixel ratio. The layout is on
 * the pixel grid.
 */
export function drawText(
  context: TextPencil,
  texts: readonly string[],
  layout: TextLayout,
  { boxWidth, pixelRatio, measure, inkOf, hasLetters }: TextSurface,
): void {
  const { fontSize, offsetTop, lines } = layout;
  const { fontScale, language } = measure;
  const ink = context.fillStyle;
  context.save();
  context.scale(1 / fontScale, 1 / fontScale);
  prepareContext(context, language, fontSize * fontScale);
  lines.forEach((line) => {
    const exact = measure.baseline(line.fontSize, line.height, layout.face);
    const baseline = measure.hasWholeBaselines
      ? Math.round(exact * pixelRatio) / pixelRatio
      : exact;
    const y = offsetTop + line.top + baseline;
    context.direction = line.direction;
    if (line.marker !== null) {
      context.fillStyle = ink;
      drawMarker(context, line, line.marker, { y, boxWidth, fontSize, fontScale, language });
    }
    const runs = runsOf(texts[line.paragraph] ?? '', line, boxWidth, (run, look, face) =>
      measure.advance(run, sizeOfRun(look, fontSize), face),
    );
    for (const run of runs) {
      const { x, width, look } = run;
      const size = sizeOfRun(look, fontSize);
      context.fillStyle = look.color === null ? ink : inkOf(look.color);
      if (hasLetters)
        drawLetters(context, run, { y, direction: line.direction, fontSize: size, measure });
      const left = line.direction === 'rtl' ? x - width : x;
      drawRules(context, look, { left, y, width, size, fontScale });
    }
  });
  context.restore();
}

interface RulePlace {
  readonly left: number;
  readonly y: number;
  readonly width: number;
  readonly size: number;
  readonly fontScale: number;
}

/** The lines below and through some characters. */
function drawRules(
  context: TextPencil,
  { underline, strike, href }: StyledRun,
  { left, y, width, size, fontScale }: RulePlace,
): void {
  const tops = [
    ...(underline || href !== null ? [textRules.underline] : []),
    ...(strike ? [textRules.strike] : []),
  ];
  for (const top of tops) {
    context.fillRect(
      left * fontScale,
      (y + top * size) * fontScale,
      width * fontScale,
      textRules.thickness * size * fontScale,
    );
  }
}

interface LetterPlace {
  readonly y: number;
  readonly direction: TextDirection;
  readonly fontSize: number;
  readonly measure: TextMeasure;
}

function drawLetters(
  context: TextPencil,
  { text, x, face }: Run,
  { y, direction, fontSize, measure }: LetterPlace,
): void {
  const { fontScale, language } = measure;
  const pieces = scaledPieces(text, direction, measure);
  const step = direction === 'rtl' ? -1 : 1;
  let near = x;
  for (const piece of pieces) {
    const width = pieces.length === 1 ? 0 : measure.advance(piece.text, fontSize, face);
    const far = near + step * width;
    // Every piece is drawn from the side where it starts reading itself.
    const start = piece.direction === direction ? near : far;
    prepareContext(context, language, fontSize * piece.scale, face);
    context.direction = piece.direction;
    drawPiece(
      context,
      piece.text,
      { x: start * fontScale, y: y * fontScale },
      fontScale / piece.scale,
    );
    near = far;
  }
  context.direction = direction;
}

/** Moves the canvas for a piece of another scale, so that its baseline stays on a whole device pixel. */
function drawPiece(context: TextPencil, text: string, { x, y }: Point, scale: number): void {
  if (scale === 1) {
    context.fillText(text, x, y);
    return;
  }
  context.save();
  context.translate(x, y);
  context.scale(scale, scale);
  context.fillText(text, 0, 0);
  context.restore();
}

interface MarkerPlace {
  readonly y: number;
  readonly boxWidth: number;
  readonly fontSize: number;
  readonly fontScale: number;
  readonly language: string;
}

function drawMarker(
  context: TextPencil,
  { direction }: TextLine,
  { type, text, x, width, checked }: ListMarker,
  { y, boxWidth, fontSize, fontScale, language }: MarkerPlace,
): void {
  prepareContext(context, language, fontSize * fontScale);
  if (type !== 'check') {
    context.fillText(text, (direction === 'rtl' ? boxWidth - x : x) * fontScale, y * fontScale);
    return;
  }
  const left = direction === 'rtl' ? boxWidth - x - width : x;
  context.save();
  context.translate(left * fontScale, y * fontScale);
  context.scale(fontSize * fontScale, fontSize * fontScale);
  context.strokeStyle = context.fillStyle;
  context.lineWidth = checkPaths.lineWidth;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.stroke(new Path2D(pathData(checkPaths.box)));
  if (checked) context.stroke(new Path2D(pathData(checkPaths.tick)));
  context.restore();
}

interface Run {
  readonly text: string;
  /** Where the run starts reading. */
  readonly x: number;
  readonly width: number;
  readonly look: StyledRun;
  readonly face: Face;
}

function runsOf(
  text: string,
  line: TextLine,
  boxWidth: number,
  widthOf: (run: string, look: StyledRun, face: Face) => number,
): Run[] {
  const runs: Run[] = [];
  const last = line.parts.findLast(({ start }) => start < line.end);
  // A paragraph starts on its own side, and what follows goes away from there.
  const step = line.direction === 'rtl' ? -1 : 1;
  let x = line.direction === 'rtl' ? boxWidth - line.inset : line.inset;
  for (const part of inPlace(line, text)) {
    if (part.start >= line.end) continue;
    const { start, end, look, inset, isPicture } = part;
    const face = isPicture ? 'regular' : look.face;
    const run =
      text.slice(start, Math.min(end, line.end)) + (line.hyphen && part === last ? '-' : '');
    const width = widthOf(run, look, face);
    runs.push({ text: run, x: x + step * inset, width, look, face });
    x += step * (width + 2 * inset);
  }
  return runs;
}

/** From the side where the paragraph starts. Parts against its direction stand in reverse order. */
function inPlace({ parts, direction }: TextLine, text: string): PlacedPart[] {
  const placed: PlacedPart[] = [];
  let against: PlacedPart[] = [];
  for (const part of parts) {
    const characters = text.slice(part.start, part.end);
    const isRightToLeft = hasRightToLeft(characters);
    const isAgainst =
      direction === 'rtl' ? !isRightToLeft && LETTER_OR_DIGIT.test(characters) : isRightToLeft;
    if (isAgainst) {
      against.unshift(part);
      continue;
    }
    placed.push(...against, part);
    against = [];
  }
  return [...placed, ...against];
}
