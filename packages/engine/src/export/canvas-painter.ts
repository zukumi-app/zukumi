import type { Id, Rect } from '@zukumi/model';
import type { DrawGroup, DrawItem } from '../kinds/draw-item.ts';
import { inkWithin } from '../kinds/ink-name.ts';
import { pathData, roundedPath } from '../kinds/paths.ts';
import { markerLook } from '../render/marker-look.ts';
import { createPalette, type Palette, parseColor, type Rgba } from '../render/palette.ts';
import { sheetLook } from '../render/paper-look.ts';
import { drawEmoji } from '../render/picture-canvas.ts';
import { outlineOf } from '../strokes/outline.ts';
import { drawText, type TextMeasure } from '../text/index.ts';
import { dashesOf, lit, type Look } from './look.ts';
import { raisedSheet, type SheetShadow } from './raised-sheet.ts';

type Item<T extends DrawItem['type']> = Extract<DrawItem, { type: T }>;

export interface CanvasTools {
  readonly document: Document;
  readonly measure: TextMeasure;
  /** Every picture the drawing shows, null for one that cannot be loaded. */
  readonly images: ReadonlyMap<Id, ImageBitmap | null>;
}

/** Draws the same list as the board on a canvas, for pictures of any size. */
export class CanvasPainter {
  readonly #palette: Palette;
  readonly #isRaised: boolean;
  readonly #tools: CanvasTools;

  constructor({ scheme, notePaper }: Look, tools: CanvasTools) {
    this.#palette = createPalette(scheme);
    this.#isRaised = notePaper === 'raised';
    this.#tools = tools;
  }

  /** The canvas shows this part of the board. */
  paint(
    context: CanvasRenderingContext2D,
    groups: readonly DrawGroup[],
    { view, scale, background }: { view: Rect; scale: number; background: boolean },
  ): void {
    context.save();
    context.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);
    if (background) {
      context.fillStyle = this.#palette.css('canvas');
      context.fillRect(view.x, view.y, view.width, view.height);
    }
    for (const group of groups) {
      if (group.opacity === 1) this.#paintGroup(context, group, scale);
      else this.#paintTranslucent(context, group, scale);
    }
    context.restore();
  }

  /** Its parts must not shine through each other, so they come together on a canvas of their own. */
  #paintTranslucent(context: CanvasRenderingContext2D, group: DrawGroup, scale: number): void {
    const { a, e, f } = context.getTransform();
    const left = Math.floor(group.bounds.x * a + e) - 1;
    const top = Math.floor(group.bounds.y * a + f) - 1;
    const canvas = this.#tools.document.createElement('canvas');
    canvas.width = Math.ceil(group.bounds.width * a) + 3;
    canvas.height = Math.ceil(group.bounds.height * a) + 3;
    const own = contextOf(canvas);
    own.setTransform(a, 0, 0, a, e - left, f - top);
    this.#paintGroup(own, group, scale);
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = group.opacity;
    context.drawImage(canvas, left, top);
    context.restore();
  }

  #paintGroup(context: CanvasRenderingContext2D, group: DrawGroup, scale: number): void {
    context.save();
    context.transform(...group.matrix);
    for (const item of group.items) this.#paintItem(context, item, group, scale);
    context.restore();
  }

  #paintItem(
    context: CanvasRenderingContext2D,
    item: DrawItem,
    group: DrawGroup,
    scale: number,
  ): void {
    switch (item.type) {
      case 'path':
        this.#paintPath(context, item);
        break;
      case 'paper':
        if (this.#isRaised) this.#paintRaised(context, item, group);
        else this.#paintPaper(context, item);
        break;
      case 'ribbon':
        this.#paintRibbon(context, item);
        break;
      case 'image':
        this.#paintImage(context, item);
        break;
      case 'emoji':
        context.drawImage(drawEmoji(this.#tools.document, item.emoji), 0, 0, item.size, item.size);
        break;
      case 'text':
        this.#paintText(context, item, scale);
        break;
    }
  }

  #paintPath(
    context: CanvasRenderingContext2D,
    { path, fill, stroke, opacity = 1 }: Item<'path'>,
  ): void {
    const shape = new Path2D(pathData(path));
    context.save();
    context.globalAlpha = opacity;
    if (fill !== null) {
      context.fillStyle = this.#palette.css(fill);
      context.fill(shape);
    }
    if (stroke !== null && stroke.width > 0) {
      const { color, width, style } = stroke;
      context.strokeStyle = this.#palette.css(color);
      context.lineWidth = width;
      context.lineJoin = 'round';
      context.lineCap = style === 'dashed' ? 'butt' : 'round';
      const dashes = dashesOf(path, stroke);
      context.setLineDash(dashes === null ? [] : [dashes.dash, dashes.gap]);
      context.lineDashOffset = dashes?.offset ?? 0;
      context.stroke(shape);
    }
    context.restore();
  }

  #paintPaper(
    context: CanvasRenderingContext2D,
    { width, height, scale, color }: Item<'paper'>,
  ): void {
    const radius = sheetLook.radius * scale;
    const sheet = new Path2D(pathData(roundedPath({ x: 0, y: 0, width, height }, radius)));
    context.fillStyle = translucent(this.#palette.shadowNear);
    context.fill(new Path2D(pathData(roundedPath({ x: 0, y: 1, width, height }, radius))));
    context.fillStyle = this.#palette.css(color);
    context.fill(sheet);
    this.#paintEdge(context, sheet, width, scale);
  }

  #paintRaised(
    context: CanvasRenderingContext2D,
    item: Item<'paper'>,
    { object, matrix }: DrawGroup,
  ): void {
    const { width, height, scale, color } = item;
    const { outline, light, shadow } = raisedSheet(object, matrix, item);
    const { x, y, ...size } = shadow.rect;
    context.drawImage(this.#shadowPicture(shadow), x, y, size.width, size.height);
    const paper = context.createLinearGradient(0, 0, 0, height);
    const own = parseColor(this.#palette.css(color));
    for (const { at, factor } of light) paper.addColorStop(at, translucent(lit(own, factor)));
    const sheet = new Path2D(pathData(outline));
    context.fillStyle = paper;
    context.fill(sheet);
    this.#paintEdge(context, sheet, width, scale);
  }

  #paintEdge(context: CanvasRenderingContext2D, sheet: Path2D, width: number, scale: number): void {
    context.save();
    context.clip(sheet);
    context.fillStyle = translucent(this.#palette.paperEdge);
    context.fillRect(0, 0, width, sheetLook.edge * scale);
    context.restore();
  }

  #shadowPicture({ columns, rows, strengths }: SheetShadow): HTMLCanvasElement {
    const canvas = this.#tools.document.createElement('canvas');
    canvas.width = columns;
    canvas.height = rows;
    const context = contextOf(canvas);
    const picture = context.createImageData(columns, rows);
    const [red, green, blue, alpha] = this.#palette.shadowNear.map((part) => part * 255);
    strengths.forEach((strength, index) => {
      picture.data.set([red ?? 0, green ?? 0, blue ?? 0, (alpha ?? 0) * strength], 4 * index);
    });
    context.putImageData(picture, 0, 0);
    return canvas;
  }

  #paintRibbon(
    context: CanvasRenderingContext2D,
    { points, color, isMarker }: Item<'ribbon'>,
  ): void {
    const shape = new Path2D(pathData(outlineOf(points)));
    const own = parseColor(this.#palette.css(color));
    context.save();
    context.fillStyle = translucent(own);
    if (isMarker) {
      const { darkening, shine } = markerLook[this.#palette.theme];
      context.globalCompositeOperation = 'darken';
      context.globalAlpha = darkening;
      context.fill(shape);
      if (shine > 0) {
        const [red, green, blue, alpha] = own;
        context.globalCompositeOperation = 'lighten';
        context.globalAlpha = 1;
        context.fillStyle = translucent([red * shine, green * shine, blue * shine, alpha]);
        context.fill(shape);
      }
    } else {
      context.fill(shape);
    }
    context.restore();
  }

  #paintImage(
    context: CanvasRenderingContext2D,
    { media, crop, width, height }: Item<'image'>,
  ): void {
    const image = this.#tools.images.get(media) ?? null;
    if (image === null) {
      context.fillStyle = this.#palette.css('line');
      context.fillRect(0, 0, width, height);
      return;
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      image,
      crop.x * image.width,
      crop.y * image.height,
      crop.width * image.width,
      crop.height * image.height,
      0,
      0,
      width,
      height,
    );
  }

  #paintText(
    context: CanvasRenderingContext2D,
    { text, color, x, y, scale, turn = 0 }: Item<'text'>,
    zoom: number,
  ): void {
    context.save();
    context.translate(x, y);
    context.rotate(turn);
    context.scale(scale, scale);
    this.paintLines(context, { text, color, pixelRatio: zoom * scale });
    context.restore();
  }

  /** The origin of the context is the top left corner of the text box. */
  paintLines(
    context: CanvasRenderingContext2D,
    { text, color, pixelRatio }: Pick<Item<'text'>, 'text' | 'color'> & { pixelRatio: number },
  ): void {
    context.fillStyle = this.#palette.css(color);
    drawText(context, text.paragraphs, text.layout, {
      boxWidth: text.boxWidth,
      hasLetters: true,
      pixelRatio,
      measure: this.#tools.measure,
      inkOf: (ink) => this.#palette.css(inkWithin(color, ink)),
    });
  }
}

export function contextOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('No canvas context for a picture.');
  return context;
}

function translucent(color: Rgba): string {
  const digits = color.map((part) =>
    Math.round(part * 255)
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${digits.join('')}`;
}
