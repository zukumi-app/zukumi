import type { CanvasTools } from '@zukumi/engine/export';
import { LocalDocument, richText } from '../../../../packages/engine/dev/local-document.ts';
import { templates } from '../../../../packages/engine/dev/templates.ts';
import {
  createEngine,
  loadHyphenate,
  type TextFrame,
  type WritingSession,
} from '../../../../packages/engine/src/index.ts';
import { createField, type WritingField } from '../../text/page/field.ts';
import { type Area, readInk, shiftBetween } from '../../text/page/ink.ts';
import {
  BoardDrawing,
  createTextTools,
  drawOn,
  toSvg,
} from '../../../../packages/engine/src/export/index.ts';
import type { BoardObject } from './objects.ts';

/** How far the drawn text is away from the written one, in CSS pixels on the screen. */
export interface Distance {
  readonly x: number;
  readonly y: number;
}

export interface WritingBench {
  /** Opens a text as a person would, at a view given by centre and zoom. */
  write: (
    object: BoardObject,
    view: { center: { x: number; y: number }; zoom: number },
  ) => Promise<void>;
  /** Ends the writing, so that the canvas shows the text again. */
  stop: () => Promise<void>;
  lines: () => number;
  compare: (written: string, drawn: string) => Promise<Distance>;
}

/** How far two pictures of the same place are apart, in steps from 0 to 255. */
export interface Difference {
  readonly mean: number;
  /** Share of the pixels that differ by more than anybody would overlook. */
  readonly clear: number;
}

export interface ExportBench {
  /** Shows raised notes on the canvas and returns the same part of the board as an export. */
  draw: (objects: readonly BoardObject[], theme: 'light' | 'dark') => Promise<string>;
  /** Covers the page with the same as a vector picture, the way the browser shows the file. */
  showSvg: (objects: readonly BoardObject[], theme: 'light' | 'dark') => Promise<void>;
  compare: (shown: string, exported: string, area: Area) => Promise<Difference>;
}

declare global {
  interface Window {
    exportBench: ExportBench;
    writingBench: WritingBench;
  }
}

const host = document.querySelector<HTMLElement>('#board');
const layer = document.querySelector<HTMLElement>('#writing');
if (host === null || layer === null) throw new Error('The page is incomplete.');

let local = new LocalDocument();
const engine = createEngine({
  host,
  loadMedia: () => Promise.reject(new Error('There are no pictures here.')),
  theme: 'light',
  reducedMotion: true,
  wheel: 'pan',
  addKey: 'control',
  eraser: 'whole',
  readOnly: false,
  boardLanguage: 'de',
  hyphenate: await loadHyphenate('de'),
  templates,
  labels: { canvas: 'Board', describe: ({ kind }) => kind, total: String },
  newId: () => crypto.randomUUID(),
  onIntent: () => undefined,
  onState: () => undefined,
});

let writing: { session: WritingSession; field: WritingField<TextFrame> } | null = null;
let lastFrame: TextFrame | null = null;

/** Two frames for a change to appear, and then until all texts are drawn. */
async function drawn(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 250);
  });
}

function place(element: HTMLElement, frame: TextFrame): void {
  lastFrame = frame;
  element.style.width = `${String(frame.width)}px`;
  element.style.paddingTop = `${String(frame.offsetTop)}px`;
  element.style.font = `450 ${String(frame.fontSize)}px Figtree, system-ui, sans-serif`;
  element.style.lineHeight = `${String(frame.lineHeight)}px`;
  element.style.color = frame.color;
  element.style.transform = `matrix(${frame.matrix.join(', ')})`;
}

window.writingBench = {
  async write(object, view) {
    local = new LocalDocument([object]);
    engine.setDocument(local);
    engine.camera.jumpTo(view);
    await document.fonts.ready;
    await drawn();
    const session = engine.beginWriting(object.id, 'text');
    const content = object.texts['text']?.content.content ?? [];
    const paragraphs = content.map((paragraph) =>
      (paragraph.content ?? []).map(({ text }) => text).join(''),
    );
    const field = createField(
      layer,
      paragraphs,
      (texts) => session.setContent(richText(texts.join('\n'))),
      () => undefined,
    );
    place(field.view.dom, session.frame);
    session.onFrame((frame) => {
      place(field.view.dom, frame);
    });
    writing = { session, field };
    await drawn();
  },
  async stop() {
    writing?.session.end();
    writing?.field.view.destroy();
    writing = null;
    await drawn();
  },
  lines: () => lastFrame?.lines.length ?? 0,
  async compare(writtenPng, drawnPng) {
    if (lastFrame === null) throw new Error('Nothing was written.');
    const { matrix, lines, lineHeight, offsetTop } = lastFrame;
    const [zoom, , , , left, top] = matrix;
    const ratio = window.devicePixelRatio;
    const [written, onCanvas] = [await readInk(writtenPng), await readInk(drawnPng)];
    const areas = lines
      .map((line, row) => ({ line, row }))
      .filter(({ line }) => line.end > line.start)
      .map(({ line, row }): Area => ({
        left: ratio * (left + zoom * line.inset) - 6,
        right: ratio * (left + zoom * (line.inset + line.width)) + 6,
        top: ratio * (top + zoom * (offsetTop + row * lineHeight)),
        bottom: ratio * (top + zoom * (offsetTop + (row + 1) * lineHeight)),
      }));
    const farthest = (axis: 'x' | 'y'): number =>
      Math.max(
        ...areas.map((area) => Math.abs(shiftBetween(written, onCanvas, { area, axis, reach: 4 }))),
      ) / ratio;
    return { x: farthest('x'), y: farthest('y') };
  },
};

/** Steps between two colours that people see next to each other. */
const CLEAR = 16;

async function pixelsOf(png: string): Promise<ImageData> {
  const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
  const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
  if (context === null) throw new Error('No canvas context for reading pixels.');
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height);
}

/** Shows the objects on the canvas and prepares the same part of the board for an export. */
async function show(objects: readonly BoardObject[], theme: 'light' | 'dark') {
  const shown = new LocalDocument([...objects]);
  const { clientWidth: width, clientHeight: height } = host ?? document.body;
  engine.update({ theme, notePaper: 'raised' });
  engine.setDocument(shown);
  engine.camera.jumpTo({ center: { x: width / 2, y: height / 2 }, zoom: 1 });
  await document.fonts.ready;
  await drawn();
  const text = await createTextTools(document.body, 'de', await loadHyphenate('de'));
  const board = new BoardDrawing(shown, {
    text,
    language: 'de',
    personName: () => null,
    describe: () => null,
    onError: reportError,
  });
  const whole = await board.draw({ type: 'board' });
  if (whole === null) throw new Error('There is nothing to export.');
  const drawing = { ...whole, view: { x: 0, y: 0, width, height } };
  return { drawing, text, width, height, scale: window.devicePixelRatio };
}

window.exportBench = {
  async showSvg(objects, theme) {
    const { drawing, width, height } = await show(objects, theme);
    const file = toSvg(drawing.groups, {
      view: drawing.view,
      title: null,
      language: 'de',
      colors: theme,
      notePaper: 'raised',
      background: true,
      pictureOf: () => null,
    });
    const picture = new Image(width, height);
    picture.style.cssText = 'position: fixed; inset: 0;';
    picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(file)}`;
    await picture.decode();
    document.body.append(picture);
  },

  async draw(objects, theme) {
    const { drawing, text, width, height, scale } = await show(objects, theme);
    const canvas = document.createElement('canvas');
    const tools: CanvasTools = { document, measure: text.measure, images: new Map() };
    drawOn(
      canvas,
      drawing,
      {
        scheme: theme,
        notePaper: 'raised',
        background: true,
        width: Math.round(width * scale),
        height: Math.round(height * scale),
        scale,
      },
      tools,
    );
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  },

  async compare(shown, exported, area) {
    const [first, second] = [await pixelsOf(shown), await pixelsOf(exported)];
    const ratio = window.devicePixelRatio;
    let [sum, clear, count] = [0, 0, 0];
    for (let y = Math.round(area.top * ratio); y < area.bottom * ratio; y += 1) {
      for (let x = Math.round(area.left * ratio); x < area.right * ratio; x += 1) {
        const [a, b] = [4 * (y * first.width + x), 4 * (y * second.width + x)];
        const steps = [0, 1, 2].map((part) =>
          Math.abs((first.data[a + part] ?? 0) - (second.data[b + part] ?? 0)),
        );
        const step = Math.max(...steps);
        sum += step;
        clear += step > CLEAR ? 1 : 0;
        count += 1;
      }
    }
    return { mean: sum / count, clear: clear / count };
  },
};
