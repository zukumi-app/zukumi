import type { Id, Rect } from '@zukumi/model';
import { boundsOf, grow } from '../geometry.ts';
import type { DrawGroup, DrawItem } from '../kinds/draw-item.ts';
import { inkWithin } from '../kinds/ink-name.ts';
import { pathData, roundedPath } from '../kinds/paths.ts';
import { markerShine, toneOnPaper } from '../render/marker-look.ts';
import { createPalette, type Palette, parseColor, type Rgba } from '../render/palette.ts';
import { sheetLook } from '../render/paper-look.ts';
import type { AnyCanvas, CanvasMaker, FlatCanvas, Pencil } from '../render/pencil.ts';
import { drawEmoji } from '../render/picture-canvas.ts';
import { outlineOf } from '../strokes/outline.ts';
import { drawText, type TextMeasure } from '../text/index.ts';
import { Grounds, type Region, regionsOf } from './grounds.ts';
import { dashesOf, lit, type Look } from './look.ts';
import { raisedSheet, type SheetShadow } from './raised-sheet.ts';

type Item<T extends DrawItem['type']> = Extract<DrawItem, { type: T }>;

export interface CanvasTools {
  readonly document: CanvasMaker<AnyCanvas>;
  readonly measure: TextMeasure;
  /** Every picture the drawing shows, null for one that cannot be loaded. */
  readonly images: ReadonlyMap<Id, ImageBitmap | null>;
}

/** Draws the same list as the board on a canvas, for pictures of any size. */
export class CanvasPainter {
  readonly #palette: Palette;
  readonly #isRaised: boolean;
  readonly #grounds: Grounds;
  readonly #tools: CanvasTools;

  constructor({ scheme, notePaper }: Look, tools: CanvasTools) {
    this.#palette = createPalette(scheme);
    this.#isRaised = notePaper === 'raised';
    this.#grounds = new Grounds(this.#palette, this.#isRaised);
    this.#tools = tools;
  }

  /** The canvas shows this part of the board. */
  paint(
    context: Pencil,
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
      this.#grounds.add(group);
    }
    context.restore();
  }

  /** Its parts must not shine through each other, so they come together on a canvas of their own. */
  #paintTranslucent(context: Pencil, group: DrawGroup, scale: number): void {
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

  #paintGroup(context: Pencil, group: DrawGroup, scale: number): void {
    context.save();
    context.transform(...group.matrix);
    for (const item of group.items) this.#paintItem(context, item, group, scale);
    context.restore();
  }

  #paintItem(context: Pencil, item: DrawItem, group: DrawGroup, scale: number): void {
    switch (item.type) {
      case 'path':
        this.#paintPath(context, item);
        break;
      case 'paper':
        if (this.#isRaised) this.#paintRaised(context, item, group);
        else this.#paintPaper(context, item);
        break;
      case 'ribbon':
        this.#paintRibbon(context, item, group);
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

  #paintPath(context: Pencil, { path, fill, stroke, opacity = 1 }: Item<'path'>): void {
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

  #paintPaper(context: Pencil, { width, height, scale, color }: Item<'paper'>): void {
    const radius = sheetLook.radius * scale;
    const sheet = new Path2D(pathData(roundedPath({ x: 0, y: 0, width, height }, radius)));
    context.fillStyle = translucent(this.#palette.shadowNear);
    context.fill(new Path2D(pathData(roundedPath({ x: 0, y: 1, width, height }, radius))));
    context.fillStyle = this.#palette.css(color);
    context.fill(sheet);
    this.#paintEdge(context, sheet, width, scale);
  }

  #paintRaised(context: Pencil, item: Item<'paper'>, { object, matrix }: DrawGroup): void {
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

  #paintEdge(context: Pencil, sheet: Path2D, width: number, scale: number): void {
    context.save();
    context.clip(sheet);
    context.fillStyle = translucent(this.#palette.paperEdge);
    context.fillRect(0, 0, width, sheetLook.edge * scale);
    context.restore();
  }

  #shadowPicture({ columns, rows, strengths }: SheetShadow): AnyCanvas {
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
    context: Pencil,
    { points, color, isMarker }: Item<'ribbon'>,
    group: DrawGroup,
  ): void {
    const path = outlineOf(points);
    const shape = new Path2D(pathData(path));
    const shine = markerShine[this.#palette.theme];
    const area = boundsOf(path);
    context.save();
    context.fillStyle = this.#palette.css(isMarker ? toneOnPaper(color) : color);
    if (isMarker) context.globalCompositeOperation = 'darken';
    if (!isMarker || shine === 0 || area === null) context.fill(shape);
    else {
      const grounds = this.#grounds.below(group);
      // Painted twice at the same place, both stay as they are.
      for (const region of regionsOf(grounds, true)) fillWithin(context, shape, region, area);
      context.globalCompositeOperation = 'lighten';
      context.fillStyle = translucent(lit(parseColor(this.#palette.css(color)), shine));
      for (const region of regionsOf(grounds, false)) fillWithin(context, shape, region, area);
    }
    context.restore();
  }

  #paintImage(context: Pencil, { media, crop, width, height }: Item<'image'>): void {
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
    context: Pencil,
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
    context: Pencil,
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

export function contextOf(canvas: FlatCanvas): Pencil {
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('No canvas context for a picture.');
  return context;
}

function fillWithin(context: Pencil, shape: Path2D, { inside, outside }: Region, area: Rect): void {
  const { x, y, width, height } = grow(area, 1);
  context.save();
  if (inside !== null) context.clip(new Path2D(pathData(inside)));
  for (const path of outside) {
    const others = new Path2D(pathData(path));
    others.rect(x, y, width, height);
    context.clip(others, 'evenodd');
  }
  context.fill(shape);
  context.restore();
}

function translucent(color: Rgba): string {
  const digits = color.map((part) =>
    Math.round(part * 255)
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${digits.join('')}`;
}
