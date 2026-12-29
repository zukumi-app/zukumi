import {
  objectSize,
  type BoardObject,
  type ObjectOf,
  type Point,
  type Rect,
  type RichText,
} from '@zukumi/model';
import { centerOf, contains, type Size, transformed, untransformed } from '../geometry.ts';
import type { DrawGroup, LaidOutText } from '../kinds/draw-item.ts';
import { viewOf } from '../kinds/index.ts';
import type {
  TextSurroundings,
  CaptionTools,
  Placement,
  SizeOf,
  TextPlace,
  Way,
} from '../kinds/kind-view.ts';
import { areLaterPartsHere, later } from '../later/index.ts';
import { titleScaleAt } from './title-scale.ts';
import {
  checkAt,
  type CheckHit,
  type ParagraphRange,
  plainParagraph,
  type StyledParagraph,
  styledParagraphs,
} from '../text/index.ts';
import {
  type TextTools,
  type KnownText,
  type SceneObject,
  type WritingText,
  NO_WAY,
  NO_SIZE,
  NOTHING_LAID_OUT,
} from './scene-object.ts';
import {
  shownPersonOf,
  matrixOfText,
  heightOf,
  extentOf,
  placeholder,
  withoutLetters,
  layOutText,
  keyOf,
} from './text-drawing.ts';
import type { Arranged } from './arranged.ts';
import type { SceneHost } from './scene-host.ts';

/** No text is wider than this. */
const ENDLESS = 1_000_000;

export type CheckOfField = CheckHit & { readonly field: string; readonly paragraphs: number };

/** The texts of all objects: how they break, where they stand and how much room they need. */
export class SceneTexts {
  /** Null for example before the font is there. */
  tools: TextTools | null = null;
  writing: WritingText | null = null;
  captionTools: CaptionTools = { language: 'en', personName: () => null };
  #captions = new WeakMap<BoardObject, Readonly<Record<string, string>>>();
  #titleScale = 1;
  /** For what does not depend on other texts. */
  #bare: TextSurroundings = { sizeOf: NOTHING_LAID_OUT, titleScale: 1 };
  readonly #host: SceneHost;
  readonly #arranged: Arranged;

  constructor(host: SceneHost, arranged: Arranged) {
    this.#host = host;
    this.#arranged = arranged;
  }

  /** Titles grow when the board gets small. Returns whether they do now. */
  setZoom(zoom: number): boolean {
    const titleScale = titleScaleAt(zoom);
    if (titleScale === this.#titleScale) return false;
    this.#titleScale = titleScale;
    this.#bare = { sizeOf: NOTHING_LAID_OUT, titleScale };
    return true;
  }

  forgetCaptions(): void {
    this.#captions = new WeakMap();
  }

  forgetCaptionsOf(object: BoardObject): void {
    this.#captions.delete(object);
  }

  /** For an object that has only moved. */
  keepCaptions(before: BoardObject, object: BoardObject): void {
    const captions = this.#captions.get(before);
    if (captions !== undefined) this.#captions.set(object, captions);
  }

  #surroundingsOf({ object, texts }: SceneObject): TextSurroundings {
    return { sizeOf: this.sizesOf(object, texts), titleScale: this.#titleScale };
  }

  /**
   * The font size on the board that a note takes by itself, whatever it has agreed on with others.
   * Null without text, or before the font is there.
   */
  naturalFontSize(note: ObjectOf<'note'> & BoardObject): number | null {
    const content = note.texts['text']?.content;
    const paragraphs = content === undefined ? [] : styledParagraphs(content);
    if (this.tools === null || paragraphs.every(({ text }) => text === '')) return null;
    const free = { ...note, props: { ...note.props, fontSizeLimit: null } };
    const place = viewOf(free).textBox(free, 'text', NO_WAY, { sizeOf: NOTHING_LAID_OUT });
    return layOutText(paragraphs, place, this.tools).layout.fontSize * note.props.scale;
  }

  /** How wide a text would be if no line had to break, 0 without one. */
  wholeWidthOf(object: BoardObject, field: string): number {
    const content = object.texts[field]?.content;
    if (content === undefined || this.tools === null) return 0;
    const place = viewOf(object).textBox(object, field, NO_WAY, this.#bare);
    const endless = { ...place, width: ENDLESS };
    return layOutText(styledParagraphs(content), endless, this.tools).layout.width;
  }

  layOutAll({ object, texts, way }: SceneObject): void {
    this.#host.attempt(() => {
      const fields = new Set([
        ...Object.keys(object.texts),
        ...Object.keys(this.captionsOf(object)),
      ]);
      // Some follow from properties, or from where the pointer is, and are gone with them.
      for (const known of texts.keys()) if (!fields.has(known)) texts.delete(known);
      for (const field of fields) this.textOf(object, field, texts, way);
    }, undefined);
  }

  /**
   * Where characters of an object stand, in its own coordinates and turned in degrees around the
   * middle. Empty if they are not visible.
   */
  placesOf(
    entry: SceneObject,
    field: string,
    paragraphs: ParagraphRange,
  ): (Rect & { readonly rotation: number })[] {
    const text = this.textOf(entry.object, field, entry.texts, entry.way);
    if (text === null || this.tools === null) return [];
    const place = viewOf(entry.object).textBox(
      entry.object,
      field,
      entry.way,
      this.#surroundingsOf(entry),
    );
    const { height, scale } = place;
    const matrix = matrixOfText(place);
    return later()
      .rangeRects(text, paragraphs, this.tools.measure)
      .filter(({ y }) => height === null || y < height)
      .map((rect) => {
        const [ownWidth, ownHeight] = [rect.width * scale, rect.height * scale];
        const { x, y } = centerOf(rect);
        const middle = transformed(matrix, { x: x * scale, y: y * scale });
        return {
          x: middle.x - ownWidth / 2,
          y: middle.y - ownHeight / 2,
          width: ownWidth,
          height: ownHeight,
          rotation: ((place.turn ?? 0) * 180) / Math.PI,
        };
      });
  }

  /**
   * The item of a check list whose box lies at a point of the board. Letters smaller than the given
   * size on the board cannot be read, so nobody ticks them.
   */
  checkAt(entry: SceneObject, point: Point, smallest: number): CheckOfField | null {
    const { object, matrix, texts } = entry;
    const own = untransformed(matrix, point);
    // A table keeps its grid for as long as its cells are measured in the same way.
    const surroundings = this.#surroundingsOf(entry);
    for (const [field, { laidOut, object: drawn }] of texts) {
      const paragraphs = object.texts[field]?.content.content.length ?? 0;
      // What is seen no longer tells which item is which.
      if (drawn.texts[field]?.content.content.length !== paragraphs) continue;
      const place = viewOf(object).textBox(object, field, entry.way, surroundings);
      const hit = checkIn(laidOut, place, own, smallest);
      if (hit !== null) return { ...hit, field, paragraphs };
    }
    return null;
  }

  /**
   * Whether the name of the person in charge stands at a point of the board. As with check lists,
   * nobody means a name that is too small to read.
   */
  hasAssigneeAt(entry: SceneObject, point: Point, smallest: number): boolean {
    const { object, matrix, texts } = entry;
    const name = texts.get('assignee')?.laidOut;
    const view = viewOf(object);
    if (name === undefined || view.assigneePlace === undefined) return false;
    const sizeOf = this.sizesOf(entry.object, entry.texts);
    const { scale } = view.textBox(object, 'assignee', entry.way, { sizeOf });
    if (name.layout.fontSize * scale < smallest) return false;
    const place = view.assigneePlace(object, name, sizeOf);
    return contains(place, untransformed(matrix, point));
  }

  /** Where a text stands and how it breaks, also for a field that is being written in. */
  placeText(
    object: BoardObject,
    field: string,
    content: RichText,
  ): { place: TextPlace; laidOut: LaidOutText } | null {
    if (this.tools === null) return null;
    const known = this.#host.get(object.id);
    const sizeOf = this.sizesOf(object, known?.texts ?? new Map<string, KnownText>());
    const place = viewOf(object).textBox(object, field, known?.way ?? NO_WAY, {
      sizeOf,
      titleScale: this.#titleScale,
    });
    const width = place.growsTo ?? place.width;
    return {
      place,
      laidOut: layOutText(styledParagraphs(content), { ...place, width }, this.tools),
    };
  }

  /** An object that cannot be measured keeps its saved size. Drawing it fails too and reports why. */
  measured(object: BoardObject, texts: Map<string, KnownText>): Size | undefined {
    try {
      return viewOf(object).measure?.(object, this.sizesOf(object, texts));
    } catch {
      return undefined;
    }
  }

  sizeOf(object: BoardObject, texts: Map<string, KnownText>): Size {
    if (object.kind === 'stack' && areLaterPartsHere()) {
      return later().stackSize(object, this.#arranged.papers.get(object.id)?.length ?? 0);
    }
    const measured = this.measured(object, texts);
    if (measured !== undefined) {
      const { width, height } = measured;
      return { width, height: Math.max(height, this.#arranged.heights.get(object.id) ?? 0) };
    }
    const { width, height } = objectSize(object);
    if (height !== 'content') return { width, height };
    if (this.tools === null) return { width, height: 1 };
    return this.#writtenSize(object, width) ?? this.#contentSize(object, width, texts);
  }

  /** The size of an object while somebody writes in it, null if nobody does. */
  #writtenSize(object: BoardObject, width: number): Size | null {
    const { writing } = this;
    if (writing?.object !== object.id) return null;
    const placed = this.placeText(object, writing.field, writing.content);
    if (placed === null) return null;
    const { layout } = placed.laidOut;
    return {
      width: placed.place.growsTo === null ? width : Math.max(1, Math.ceil(layout.width)),
      height: heightOf(layout),
    };
  }

  #contentSize(object: BoardObject, width: number, texts: Map<string, KnownText>): Size {
    const text = this.textOf(object, 'text', texts, NO_WAY);
    return { width, height: text === null ? 1 : heightOf(text.layout) };
  }

  captionsOf(object: BoardObject): Readonly<Record<string, string>> {
    const known = this.#captions.get(object);
    if (known !== undefined) return known;
    const count =
      this.#arranged.papers.get(object.id)?.length ??
      this.#arranged.hiddenTopics.get(object.id) ??
      0;
    const captions = viewOf(object).captions?.(object, { ...this.captionTools, count }) ?? {};
    this.#captions.set(object, captions);
    return captions;
  }

  /** How much room each text of an object takes, also the one that is being written. */
  sizesOf(object: BoardObject, texts: Map<string, KnownText>): SizeOf {
    return (field) => {
      const writing = this.writing;
      if (this.tools !== null && writing?.object === object.id && writing.field === field) {
        const view = viewOf(object);
        const place = view.textBox(object, field, NO_WAY, this.#bare);
        const box = { ...place, width: place.growsTo ?? place.width };
        const { layout } = layOutText(styledParagraphs(writing.content), box, this.tools);
        // Even without a character yet, somebody needs the room.
        return { width: Math.max(1, layout.width), height: heightOf(layout) };
      }
      const layout = this.textOf(object, field, texts, NO_WAY)?.layout;
      return layout === undefined ? NO_SIZE : { width: layout.width, height: heightOf(layout) };
    };
  }

  textOf(
    object: BoardObject,
    field: string,
    texts: Map<string, KnownText>,
    way: Way,
  ): LaidOutText | null {
    const known = texts.get(field);
    const titleScale = this.#titleScale;
    const isSame = known?.object === object && known.titleScale === titleScale;
    if (isSame && object.texts[field] !== undefined) return known.laidOut;
    const paragraphs = this.#paragraphsOf(object, field);
    if (paragraphs === null || this.tools === null) return null;
    // Only its place depends on the other texts, and that is not needed here.
    const place = viewOf(object).textBox(object, field, way, this.#bare);
    const key = keyOf(place, paragraphs);
    const laidOut = known?.key === key ? known.laidOut : layOutText(paragraphs, place, this.tools);
    texts.set(field, { object, titleScale, key, laidOut });
    return laidOut;
  }

  /** Written by people, or following from properties. Null without either. */
  #paragraphsOf(object: BoardObject, field: string): readonly StyledParagraph[] | null {
    const content = object.texts[field]?.content;
    if (content !== undefined) return styledParagraphs(content);
    const caption = this.captionsOf(object)[field];
    return caption === undefined ? null : [plainParagraph(caption)];
  }

  placementOf(
    object: BoardObject,
    { width, height }: Size,
    way: Way,
    texts: Map<string, KnownText>,
  ): Placement {
    const sizeOf = this.sizesOf(object, texts);
    return { width, height, way, sizeOf, titleScale: this.#titleScale };
  }

  extentOf(
    object: BoardObject,
    placed: Pick<SceneObject, 'rect' | 'box' | 'matrix' | 'way' | 'texts'>,
  ): Rect {
    const placement = this.placementOf(object, placed.box, placed.way, placed.texts);
    return extentOf(object, placed, placement);
  }

  draw(entry: SceneObject, expanded: boolean): DrawGroup {
    const { object, extent, box, matrix, way, texts } = entry;
    const view = viewOf(object);
    const text = (field: string): LaidOutText | null => {
      const writing = this.writing;
      if (writing?.object !== object.id || writing.field !== field) {
        return texts.get(field)?.laidOut ?? null;
      }
      const placed = this.placeText(object, field, writing.content);
      return placed === null ? null : withoutLetters(placed.laidOut);
    };
    const group = { object: object.id, matrix, bounds: extent };
    try {
      const placement = this.placementOf(object, box, way, texts);
      const papers = this.#arranged.papers.get(object.id) ?? [];
      const person = shownPersonOf(object);
      const figure = person === null ? null : (this.captionTools.figureOf?.(person) ?? null);
      const items = view.draw(object, { ...placement, text, expanded, papers, figure });
      return { ...group, opacity: view.opacity(object), items };
    } catch (error) {
      this.#host.onError(error);
      return { ...group, opacity: 1, items: [placeholder(object, box)] };
    }
  }
}

/** The item whose box is at a point of the object, if its letters are not too small to read. */
function checkIn(
  { layout, boxWidth }: LaidOutText,
  place: TextPlace,
  own: Point,
  smallest: number,
): CheckHit | null {
  const { height, scale } = place;
  const within = untransformed(matrixOfText(place), own);
  const at = { x: within.x / scale, y: within.y / scale };
  const isShown = height === null || (at.y >= 0 && at.y < height);
  if (!isShown || layout.fontSize * scale < smallest) return null;
  return checkAt(layout, boxWidth, at);
}
