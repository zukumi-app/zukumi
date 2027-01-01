import type { Contour, FontInstance } from './font/instance.ts';

export interface Origin {
  readonly font: string;
  readonly copyright: string;
}

function noticeOf({ font, copyright }: Origin): string[] {
  return [
    `// Generated from the font ${font}. Do not edit.`,
    `// Copyright ${copyright}`,
    '// Under the SIL Open Font License, Version 1.1 (https://openfontlicense.org).',
  ];
}

const UNITS_PER_EM = 1000;
/** Line ends and other characters without a shape come before it. */
const FIRST_VISIBLE = 0x20;

/** Writes the outlines of one face as a module. Where files share a character, the first one counts. */
export function renderGlyphs(files: readonly FontInstance[], origin: Origin): string {
  const glyphs = new Map(
    files.toReversed().flatMap((file) => {
      if (file.unitsPerEm !== UNITS_PER_EM)
        throw new Error('The font has another size than expected.');
      return [...file.glyphs];
    }),
  );
  const lines = [...glyphs]
    .filter(([code]) => code >= FIRST_VISIBLE)
    .sort(([a], [b]) => a - b)
    .map(([code, { advance, contours }]) => {
      const outline = contours.map(renderContour).join('');
      return `  ${JSON.stringify(String.fromCodePoint(code))}: [${String(rounded(advance))}, '${outline}'],`;
    });
  return [
    ...noticeOf(origin),
    "import type { Glyphs } from '../../glyphs.ts';",
    '',
    'export const glyphs: Glyphs = {',
    ...lines,
    '};',
    '',
  ].join('\n');
}

/** Lines and quadratic curves. Between two points beside the line lies one on it. */
function renderContour(contour: Contour): string {
  const first = contour.findIndex(({ isOnLine }) => isOnLine);
  const [start, ...rest] =
    first === -1
      ? [middleOf(contour.at(-1), contour[0]), ...contour]
      : [...contour.slice(first), ...contour.slice(0, first)];
  if (start === undefined) return '';
  let commands = `M${place(start)}`;
  let control: Point | null = null;
  for (const point of [...rest, { ...start, isOnLine: true }]) {
    if (point.isOnLine) {
      commands += control === null ? `L${place(point)}` : `Q${place(control)} ${place(point)}`;
      control = null;
    } else {
      if (control !== null) {
        commands += `Q${place(control)} ${place(middleOf(control, point))}`;
      }
      control = point;
    }
  }
  return `${commands}Z`;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

function middleOf(a: Point = { x: 0, y: 0 }, b: Point = a): Point & { isOnLine: true } {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, isOnLine: true };
}

function place({ x, y }: Point): string {
  return `${String(rounded(x))} ${String(rounded(y))}`;
}

function rounded(value: number): number {
  // Adding zero turns a negative zero into a plain one.
  return Math.round(value) + 0;
}
