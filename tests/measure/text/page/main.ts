import {
  createBrowserMeasure,
  createWordSplitter,
  drawText,
  fixedSize,
  layoutText,
  loadBoardFont,
  loadHyphenate,
  NOTE_ATTEMPTS,
  onPixelGrid,
  plainParagraph,
  styledParagraphs,
  type TextBox,
  type TextLayout,
} from '../../../../packages/engine/src/text/index.ts';
import type { StyledRun } from '../../../../packages/engine/src/text/styled.ts';
import type { TextCase } from '../cases.ts';
import { createField, inkOf, type WritingField } from './field.ts';
import { type Area, inkWithin, readInk, shiftBetween } from './ink.ts';
import { createListBench, type ListBench } from './lists.ts';
import { readableLines, seenLines } from './lines.ts';

const boxes: Readonly<Record<TextCase['box'], TextBox>> = {
  note: { width: 168, height: 160, align: 'center', attempts: NOTE_ATTEMPTS },
  'wide note': { width: 308, height: 160, align: 'center', attempts: NOTE_ATTEMPTS },
  'free text': { width: 480, height: null, align: 'start', attempts: fixedSize(24) },
  start: { width: 180, height: 200, align: 'start', attempts: fixedSize(18) },
  end: { width: 180, height: 200, align: 'end', attempts: fixedSize(18) },
  // The room for text in a diamond of 180 × 140.
  'narrow diamond': { width: 86, height: 66, align: 'center', attempts: fixedSize(18) },
};

/** Where the text box sits on the page. Fractions are the normal case on a board. */
const ORIGIN = { x: 24.3, y: 17.6 };

export interface Geometry {
  readonly fontSize: number;
  readonly overflows: boolean;
  /** Lines the engine calculated and lines the browser shows, as readable text. */
  readonly engineLines: string[];
  readonly fieldLines: string[];
  /** Largest distance between calculated and shown line edges, in CSS pixels on the screen. */
  readonly farthestEdge: number;
}

export interface PixelDifference {
  /** Largest distances over all lines, in CSS pixels on the screen. */
  readonly farthestX: number;
  readonly farthestY: number;
  /** Darkness of the canvas relative to the field. */
  readonly inkRatio: number;
}

export interface TypingReport {
  readonly text: string[];
  readonly updates: number;
  readonly mismatches: string[];
}

export interface Bench {
  show: (textCase: TextCase, zoom: number) => Promise<Geometry>;
  only: (layer: 'field' | 'canvas') => void;
  /** The part of the page that holds the whole text. */
  stage: () => { x: number; y: number; width: number; height: number };
  comparePixels: (field: string, canvas: string) => Promise<PixelDifference>;
  redrawShifted: (x: number, y: number) => void;
  typingReport: () => TypingReport;
  fieldLines: () => string[];
  /** Puts the text cursor there, as a click would. */
  placeCursor: (paragraph: number, offset: number) => void;
  cursor: () => { paragraph: number; offset: number; left: number; top: number };
  timeLayouts: (texts: readonly string[]) => number;
}

declare global {
  interface Window {
    bench: Bench;
    lists: ListBench;
  }
}

const host = document.querySelector<HTMLElement>('#host');
const canvas = document.querySelector<HTMLCanvasElement>('#canvas');
const context = canvas?.getContext('2d') ?? null;
if (host === null || canvas === null || context === null)
  throw new Error('The page is incomplete.');

await loadBoardFont(document);
await document.fonts.load('italic 450 16px Figtree', 'a\u0105');
const measure = createBrowserMeasure(host, window.devicePixelRatio, 'de');
const splitters = {
  en: createWordSplitter('en', await loadHyphenate('en')),
  de: createWordSplitter('de', await loadHyphenate('de')),
};

let field: WritingField<TextLayout> | null = null;
let shown: { textCase: TextCase; box: TextBox; zoom: number } | null = null;
let updates = 0;
let mismatches: string[] = [];

function current(): {
  field: WritingField<TextLayout>;
  textCase: TextCase;
  box: TextBox;
  zoom: number;
} {
  if (field === null || shown === null) throw new Error('Nothing is shown yet.');
  return { field, ...shown };
}

function stage(): { x: number; y: number; width: number; height: number } {
  const { field: writing, box, zoom } = current();
  const { offsetTop, lineHeight, lines } = writing.layout();
  // Multiples of four are whole device pixels at a ratio of 1.25 too.
  const roundUp = (length: number): number => Math.ceil(length / 4) * 4;
  const width = roundUp(2 * ORIGIN.x + zoom * box.width);
  const height = roundUp(2 * ORIGIN.y + zoom * (offsetTop + lines.length * lineHeight));
  if (width > window.innerWidth || height > window.innerHeight) {
    throw new Error(`The window is too small for ${String(width)} × ${String(height)} px.`);
  }
  return { x: 0, y: 0, width, height };
}

function draw(shiftX = 0, shiftY = 0): void {
  const { field: writing, box, zoom } = current();
  if (canvas === null || context === null) return;
  const ratio = window.devicePixelRatio;
  const { width, height } = stage();
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.style.width = `${String(width)}px`;
  canvas.style.height = `${String(height)}px`;
  const scale = ratio * zoom;
  context.setTransform(
    scale,
    0,
    0,
    scale,
    ratio * (ORIGIN.x + shiftX),
    ratio * (ORIGIN.y + shiftY),
  );
  context.fillStyle = '#000';
  const { lines, ...layout } = writing.layout();
  // Markers and lines always stand on the canvas, so the field has only the letters.
  const letters = {
    ...layout,
    lines: lines.map((line) => ({
      ...line,
      marker: null,
      parts: line.parts.map((part) => ({
        ...part,
        look: { ...part.look, underline: false, strike: false, href: null },
      })),
    })),
  };
  drawText(context, writing.paragraphs(), letters, {
    boxWidth: box.width,
    pixelRatio: ratio,
    measure,
    inkOf,
    hasLetters: true,
  });
}

function place(view: HTMLElement, layout: TextLayout, box: TextBox, zoom: number): void {
  view.style.width = `${String(box.width)}px`;
  view.style.paddingTop = `${String(layout.offsetTop)}px`;
  view.style.font = `450 ${String(layout.fontSize)}px Figtree, system-ui, sans-serif`;
  view.style.lineHeight = `${String(layout.lineHeight)}px`;
  view.style.transform = `matrix(${String(zoom)}, 0, 0, ${String(zoom)}, ${String(ORIGIN.x)}, ${String(ORIGIN.y)})`;
}

function geometry(): Geometry {
  const { field: writing, box, zoom } = current();
  const layout = writing.layout();
  const paragraphs = writing.paragraphs();
  const calculated = layout.lines.filter(({ next }) => next > 0);
  const texts = readableLines(paragraphs, calculated);
  return {
    fontSize: layout.fontSize,
    overflows: layout.overflows,
    engineLines: texts,
    fieldLines: fieldLines(writing),
    farthestEdge: Math.max(
      0,
      ...runEdges(writing, box).map(({ x, seen: at }) => Math.abs(ORIGIN.x + zoom * x - at)),
    ),
  };
}

/**
 * Calculated and shown sides of every run. Whole runs only, because WebKit rounds the box of a
 * partly selected one.
 */
function runEdges(writing: WritingField<TextLayout>, box: TextBox): { x: number; seen: number }[] {
  const layout = writing.layout();
  const elements = Array.from(writing.view.dom.querySelectorAll('p > span'));
  let index = 0;
  return layout.lines.flatMap((line) => {
    const text = writing.paragraphs()[line.paragraph] ?? '';
    let x = line.inset;
    const edges: { x: number; seen: number }[] = [];
    const compare = (run: string, face: StyledRun['face']): void => {
      const width = measure.advance(run, layout.fontSize, face);
      const range = document.createRange();
      const element = elements[index];
      if (element?.textContent !== run)
        throw new Error(`The field does not show the run "${run}".`);
      index += 1;
      range.selectNodeContents(element);
      const { left, right } = range.getBoundingClientRect();
      const sides = [x, x + width];
      x += width;
      if (line.direction === 'rtl') {
        const [near = 0, far = 0] = sides.map((side) => box.width - side);
        edges.push({ x: near, seen: right }, { x: far, seen: left });
      } else {
        const [near = 0, far = 0] = sides;
        edges.push({ x: near, seen: left }, { x: far, seen: right });
      }
    };
    for (const { start, end, look, inset, isPicture } of line.parts) {
      x += inset;
      compare(text.slice(start, end), isPicture ? 'regular' : look.face);
      x += inset;
    }
    return edges;
  });
}

function fieldLines(writing: WritingField<TextLayout>): string[] {
  const paragraphs = writing.paragraphs();
  const seen = seenLines(writing.view.dom);
  return seen.map(({ paragraph, start, end }, index) => {
    const visible = (paragraphs[paragraph] ?? '').slice(start, end);
    return visible + (hyphenShown(writing.view.dom, index, seen.length) ? '-' : '');
  });
}

/** Generated content is not in the document text, only its style tells. */
function hyphenShown(root: HTMLElement, line: number, count: number): boolean {
  const ends = Array.from(root.querySelectorAll('p')).flatMap((paragraph) => {
    const runs = Array.from(paragraph.querySelectorAll('.line-end'));
    return paragraph.textContent === '' ? [] : [...runs, null];
  });
  if (ends.length !== count) throw new Error('The field ends another number of lines.');
  const end = ends[line] ?? null;
  return end !== null && getComputedStyle(end, '::after').content.startsWith('"-');
}

const listHost = document.createElement('div');
document.body.append(listHost);
window.lists = createListBench(listHost);

window.bench = {
  async show(textCase, zoom) {
    field?.view.destroy();
    const box = boxes[textCase.box];
    shown = { textCase, box, zoom };
    updates = 0;
    mismatches = [];
    await document.fonts.ready;
    const layoutOf = (paragraphs: readonly string[]): TextLayout =>
      onPixelGrid(
        layoutText(
          textCase.content === undefined
            ? paragraphs.map(plainParagraph)
            : styledParagraphs(textCase.content),
          box,
          measure,
          splitters[textCase.language],
        ),
        window.devicePixelRatio,
      );
    const created = createField(host, textCase.paragraphs, layoutOf, () => {
      place(created.view.dom, created.layout(), box, zoom);
      updates += 1;
      checkAfterTyping();
    });
    field = created;
    place(created.view.dom, created.layout(), box, zoom);
    draw();
    return geometry();
  },
  only(layer) {
    host.style.visibility = layer === 'field' ? 'visible' : 'hidden';
    canvas.style.visibility = layer === 'canvas' ? 'visible' : 'hidden';
  },
  stage,
  redrawShifted: draw,
  async comparePixels(fieldPng, canvasPng) {
    const { field: writing, box, zoom } = current();
    const [first, second] = [await readInk(fieldPng), await readInk(canvasPng)];
    const ratio = window.devicePixelRatio;
    const layout = writing.layout();
    const areas = layout.lines
      .map((line, row) => ({ line, row }))
      .filter(({ line }) => line.end > line.start)
      .map(({ line, row }): Area => {
        const start = line.direction === 'rtl' ? box.width - line.inset - line.width : line.inset;
        const margin = 6;
        return {
          left: ratio * (ORIGIN.x + zoom * start) - margin,
          right: ratio * (ORIGIN.x + zoom * (start + line.width)) + margin,
          top: ratio * (ORIGIN.y + zoom * (layout.offsetTop + row * layout.lineHeight)),
          bottom: ratio * (ORIGIN.y + zoom * (layout.offsetTop + (row + 1) * layout.lineHeight)),
        };
      });
    const sum = (ink: typeof first): number =>
      areas.reduce((total, area) => total + inkWithin(ink, area), 0);
    const lineHeight = ratio * zoom * layout.lineHeight;
    const reach = Math.min(4, Math.floor(lineHeight / 2));
    const shifts = (parts: readonly Area[], axis: 'x' | 'y'): number[] =>
      parts.map((area) => shiftBetween(first, second, { area, axis, reach }));
    return {
      farthestX: farthest(shifts(areas.flatMap(windowsOf), 'x')) / ratio,
      farthestY: farthest(shifts(areas.map(grown), 'y')) / ratio,
      inkRatio: sum(second) / sum(first),
    };
  },
  fieldLines: () => fieldLines(current().field),
  typingReport: () => ({ text: current().field.paragraphs(), updates, mismatches }),
  placeCursor(paragraph, offset) {
    current().field.placeCursor(paragraph, offset);
  },
  cursor: () => current().field.cursor(),
  timeLayouts(texts) {
    const fresh = createBrowserMeasure(host, window.devicePixelRatio, 'de');
    const start = performance.now();
    for (const text of texts) layoutText([plainParagraph(text)], boxes.note, fresh, splitters.de);
    return performance.now() - start;
  },
};

function checkAfterTyping(): void {
  // Until an input method is done, the engine does not know the text yet.
  if (current().field.view.composing) return;
  const { engineLines, fieldLines: written, farthestEdge } = geometry();
  if (engineLines.join('\n') !== written.join('\n') || farthestEdge > 0.5) {
    mismatches.push(
      `${engineLines.join(' / ')} <> ${written.join(' / ')} (${farthestEdge.toFixed(2)})`,
    );
  }
}

function farthest(shifts: readonly number[]): number {
  return Math.max(0, ...shifts.map(Math.abs));
}

/** Start, middle and end of a line, so that drift along the line shows. */
function windowsOf(area: Area): Area[] {
  const width = area.right - area.left;
  const share = Math.max(width / 3, Math.min(width, 48));
  return [area.left, area.left + (width - share) / 2, area.right - share].map((left) => ({
    ...area,
    left,
    right: left + share,
  }));
}

function grown(area: Area): Area {
  return { ...area, top: area.top - 4, bottom: area.bottom + 4 };
}
