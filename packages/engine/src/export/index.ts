// Public entry for exports. It works without WebGL, and nobody loads it before it is needed.
import {
  type BrowserMeasure,
  createBrowserMeasure,
  createWordSplitter,
  type Hyphenate,
  loadBoardFont,
} from '../text/index.ts';
import type { Language } from '@zukumi/model';
import type { TextTools } from '../scene/scene-object.ts';

export type { CanvasTools } from './canvas-painter.ts';
export {
  type Alternative,
  BoardDrawing,
  type Drawing,
  type DrawingTools,
  type ExportTarget,
  facesIn,
  picturesIn,
  type VoteResult,
} from './drawing.ts';
export type { Look } from './look.ts';
export { createPictureTools } from './pdf/browser-tools.ts';
export {
  onOneSheet,
  onSeveralSheets,
  type Paper,
  papers,
  type Sheet,
  smallestPrintedText,
} from './paper.ts';
export { type PdfOptions, toPdf } from './pdf/to-pdf.ts';
export { type PictureScale, pictureSize, usefulScales, wholePixels } from './picture-size.ts';
export { isHardToRead, smallestTextInPoints } from './readability.ts';
export { type PicturePart, type SvgOptions, toSvg } from './svg.ts';
export { measureWith, type TextFacts, textFactsOf } from './text-facts.ts';
export {
  blobOf,
  drawInTurns,
  drawOn,
  type PictureOptions,
  type PngOptions,
  toPng,
  toSheetPicture,
} from './to-png.ts';

/** Measures and breaks texts exactly as the board does. The host has to be part of the page. */
export async function createTextTools(
  host: HTMLElement,
  language: Language,
  hyphenate: Hyphenate | null,
): Promise<TextTools & { readonly measure: BrowserMeasure }> {
  const { ownerDocument: document } = host;
  await Promise.all([
    loadBoardFont(document),
    loadBoardFont(document, 'italic'),
    loadBoardFont(document, 'mono'),
  ]);
  const pixelRatio = document.defaultView?.devicePixelRatio ?? 1;
  return {
    measure: createBrowserMeasure(host, pixelRatio, language),
    splitWord: createWordSplitter(language, hyphenate),
  };
}
