import type { Point } from '@zukumi/model';
import { intersects, moved, placedAt } from '../geometry.ts';
import type { DrawGroup, DrawItem, LaidOutText, Matrix } from '../kinds/draw-item.ts';
import { inkWithin } from '../kinds/ink-name.ts';
import { largestSizeIn } from '../text/index.ts';
import { originOf } from '../kinds/moved-group.ts';
import { type EncodeContext, encodeGroup, encodeMark, type Mark } from './encode.ts';
import { InstanceList, movedInstances, type Run } from './instances.ts';
import type { Palette } from './palette.ts';
import type { Pictures } from './pictures.ts';
import type { Paper, Surface } from './surface.ts';
import {
  type PixelView,
  SMALLEST_READABLE,
  type TextAtlas,
  type TextPicture,
  type TextRequest,
} from './text-atlas.ts';
import { WaitingMarkers } from './waiting-markers.ts';

/** Drawings that lie and move together, from bottom to top. */
export interface Layer {
  readonly key: string;
  /** Changes whenever the drawings or marks do. */
  readonly revision: number;
  readonly groups: readonly DrawGroup[];
  readonly marks: readonly Mark[];
  /** Board units. */
  readonly offset: Point;
  readonly lift: number;
}

export interface Picture {
  readonly view: PixelView;
  readonly palette: Palette;
  readonly layers: readonly Layer[];
  readonly paper: Paper;
  /** Redraw what does not match the size any more. Not while the zoom still changes. */
  readonly sharpen: boolean;
  /** Time for drawing texts, and without any for cutting curves, in milliseconds. */
  readonly textBudget: number;
}

interface Uploaded {
  readonly revision: number;
  readonly atlasRevision: number;
  readonly palette: Palette;
  readonly origin: Point;
  readonly cuts: number;
  readonly encoded: readonly Encoded[];
}

interface Encoded {
  readonly data: Uint32Array<ArrayBuffer>;
  readonly runs: readonly Run[];
  readonly pictures: readonly TextPicture[];
  /** Of the pictures when they were encoded. */
  readonly versions: readonly number[];
  /** For which its curves were cut into pieces, null if it looks the same for each. */
  readonly detail: number | null;
}

/** Device pixels from the origin of a buffer up to which its numbers are precise enough. */
const FARTHEST_FROM_ORIGIN = 100_000;
/** Device pixels that a curve may be off. */
const CURVE_TOLERANCE = 0.25;
/** Finer curves would need too many pieces on a large board, as far away objects have them too. */
const FINEST_DETAIL = 8;
/** Curves may be this much coarser while the zoom changes or texts are missing. Nobody sees it. */
const COARSER_FOR_NOW = 2;

type PainterSurface = Pick<Surface, 'draw' | 'dropRectangles' | 'setRectangles'>;
type PainterAtlas = Pick<TextAtlas, 'beginFrame' | 'draw' | 'look' | 'pictureOf' | 'revision'>;
type PainterPictures = Pick<Pictures, 'ask' | 'beginFrame' | 'endFrame' | 'revision'>;

/** Turns drawings into rectangles and decides which texts need a new picture. */
export class Painter {
  readonly #surface: PainterSurface;
  readonly #atlas: PainterAtlas;
  readonly #pictures: PainterPictures;
  readonly #list = new InstanceList();
  readonly #uploaded = new Map<string, Uploaded>();
  #encoded = new WeakMap<DrawGroup, Encoded>();
  /** Rises when curves have been cut anew. */
  #cuts = 0;
  #palette: Palette | null = null;
  #origin: Point = { x: 0, y: 0 };
  /** Everything the last picture consisted of. */
  #painted: readonly unknown[] = [];

  constructor(surface: PainterSurface, atlas: PainterAtlas, pictures: PainterPictures) {
    this.#surface = surface;
    this.#atlas = atlas;
    this.#pictures = pictures;
  }

  /** Draws one picture. Returns whether some texts or curves still wait for a better one. */
  paint(picture: Picture): boolean {
    const { view, palette, layers, paper } = picture;
    if (palette !== this.#palette) {
      this.#palette = palette;
      this.#encoded = new WeakMap();
    }
    this.#keepOriginNear(view);
    const visible = visibleGroups(layers, view);
    const isTextWaiting = this.#drawTexts(picture, visible);
    const isWaiting = this.#cutCurves(picture, visible, isTextWaiting) || isTextWaiting;
    this.#askForPictures(picture, visible);
    this.#upload(layers, palette, detailOf(view));
    if (this.#isPainted(picture)) return isWaiting;
    this.#surface.draw(
      view,
      palette,
      layers.map(({ key, offset, lift }) => ({
        key,
        lift,
        offset: {
          x: view.origin.x + (this.#origin.x + offset.x) * view.scale,
          y: view.origin.y + (this.#origin.y + offset.y) * view.scale,
        },
      })),
      paper,
    );
    return isWaiting;
  }

  /** The canvas is empty, so the next picture has to be drawn even if nothing has changed. */
  forget(): void {
    this.#painted = [];
  }

  #isPainted({ view, palette, layers, paper }: Picture): boolean {
    const { origin, scale, width, height } = view;
    const parts = [
      ...[origin.x, origin.y, scale, width, height, palette, paper, this.#atlas.revision],
      this.#pictures.revision,
      this.#cuts,
      ...layers.flatMap(({ key, revision, offset, lift }) => [
        key,
        revision,
        offset.x,
        offset.y,
        lift,
      ]),
    ];
    const isSame =
      parts.length === this.#painted.length &&
      parts.every((part, index) => part === this.#painted[index]);
    this.#painted = parts;
    return isSame;
  }

  #keepOriginNear(view: PixelView): void {
    const distance = Math.max(
      Math.abs(view.origin.x + this.#origin.x * view.scale),
      Math.abs(view.origin.y + this.#origin.y * view.scale),
    );
    if (distance < FARTHEST_FROM_ORIGIN) return;
    this.#origin = {
      x: Math.round((view.width / 2 - view.origin.x) / view.scale),
      y: Math.round((view.height / 2 - view.origin.y) / view.scale),
    };
    this.#encoded = new WeakMap();
  }

  #drawTexts(
    { view, palette, sharpen, textBudget }: Picture,
    visible: readonly VisibleGroup[],
  ): boolean {
    this.#atlas.beginFrame();
    const middle = {
      x: (view.width / 2 - view.origin.x) / view.scale,
      y: (view.height / 2 - view.origin.y) / view.scale,
    };
    const waiting: { request: TextRequest; urgency: number }[] = [];
    for (const request of textsIn(visible, view, palette)) {
      const state = this.#atlas.look(request, view);
      if (state === 'sharp' || (state === 'blurred' && !sharpen)) continue;
      const distance = Math.hypot(request.x - middle.x, request.y - middle.y);
      waiting.push({ request, urgency: state === 'missing' ? distance : distance + 1e9 });
    }
    waiting.sort((a, b) => a.urgency - b.urgency);
    return this.#atlas.draw(
      waiting.map(({ request }) => request),
      view,
      textBudget,
    );
  }

  /** They arrive later and need no new rectangles, only another picture of the board. */
  #askForPictures({ view, sharpen }: Picture, visible: readonly VisibleGroup[]): void {
    this.#pictures.beginFrame();
    for (const { item } of itemsOf(visible)) {
      if (item.type !== 'image' && item.type !== 'emoji' && item.type !== 'portrait') continue;
      const side =
        item.type === 'image'
          ? Math.max(item.width / item.crop.width, item.height / item.crop.height)
          : item.size;
      // While the zoom still changes, whatever is there is good enough.
      this.#pictures.ask(item, sharpen ? side * view.scale : 1);
    }
    this.#pictures.endFrame();
  }

  /**
   * Cuts visible curves anew that do not match the zoom any more, until the time is used up. All
   * others keep their pieces until somebody sees them. Returns whether some are left.
   */
  #cutCurves(
    { view, palette, sharpen, textBudget }: Picture,
    visible: readonly VisibleGroup[],
    isTextWaiting: boolean,
  ): boolean {
    const start = performance.now();
    const detail = detailOf(view);
    const context = this.#contextFor(palette, detail);
    const isRough = !sharpen || isTextWaiting;
    let hasCut = false;
    for (const { group } of visible) {
      const cut = this.#encoded.get(group)?.detail ?? null;
      if (isCutWell(cut, detail, isRough)) continue;
      if (hasCut && performance.now() - start > textBudget) return true;
      this.#encodeGroup(group, context, detail);
      this.#cuts += 1;
      hasCut = true;
    }
    return false;
  }

  /** Hands over what has changed, and forgets layers that are gone. */
  #upload(layers: readonly Layer[], palette: Palette, detail: number): void {
    const keys = new Set(layers.map(({ key }) => key));
    for (const key of this.#uploaded.keys()) {
      if (keys.has(key)) continue;
      this.#surface.dropRectangles(key);
      this.#uploaded.delete(key);
    }
    for (const layer of layers) this.#uploadLayer(layer, palette, detail);
  }

  #uploadLayer(layer: Layer, palette: Palette, detail: number): void {
    const before = this.#sameAs(layer, palette);
    const { revision: atlasRevision } = this.#atlas;
    const cuts = this.#cuts;
    const isCut = before?.cuts === cuts;
    const isFresh = isCut && before.atlasRevision === atlasRevision;
    if (isFresh || (before !== null && layer.groups.length === 0)) return;
    const context = this.#contextFor(palette, detail);
    const encoded = this.#encode(layer, context, detail, isCut ? before.encoded : null);
    this.#surface.setRectangles(layer.key, this.#list.bytes, this.#list.runs);
    this.#uploaded.set(layer.key, {
      revision: layer.revision,
      atlasRevision,
      palette,
      origin: this.#origin,
      cuts,
      encoded,
    });
  }

  /** What the surface has of a layer, null if the layer has changed since then. */
  #sameAs({ key, revision }: Layer, palette: Palette): Uploaded | null {
    const before = this.#uploaded.get(key);
    const isSame =
      before?.revision === revision && before.palette === palette && before.origin === this.#origin;
    return isSame ? before : null;
  }

  /**
   * Writes a layer anew, which is fast, because most of it is only copied. While texts arrive this
   * happens in every frame, so then nothing is looked up by drawing.
   */
  #encode(
    layer: Layer,
    context: EncodeContext,
    detail: number,
    before: readonly Encoded[] | null,
  ): readonly Encoded[] {
    this.#list.clear();
    const waiting = new WaitingMarkers(this.#list);
    const encoded = layer.groups.map((group, index) => {
      const known = before === null ? this.#encoded.get(group) : before[index];
      const current =
        known !== undefined && isCurrent(known)
          ? known
          : (this.#movedAlong(group) ?? this.#encodeGroup(group, context, detail));
      waiting.append(current, group.bounds);
      return current;
    });
    waiting.release();
    // A layer may end with a marker, whose blending would turn marks into black boxes.
    this.#list.beginRun('plain');
    for (const mark of layer.marks) encodeMark(mark, this.#list, context);
    return encoded;
  }

  /** What a group needs that has only been moved, null if it has to be encoded from scratch. */
  #movedAlong(group: DrawGroup): Encoded | null {
    const origin = originOf(group);
    if (origin === undefined) return null;
    const known = this.#encoded.get(origin);
    if (known === undefined || !isCurrent(known)) return null;
    const [, , , , x, y] = group.matrix;
    const [, , , , fromX, fromY] = origin.matrix;
    const encoded = { ...known, data: movedInstances(known.data, { x: x - fromX, y: y - fromY }) };
    this.#encoded.set(group, encoded);
    return encoded;
  }

  #encodeGroup(group: DrawGroup, context: EncodeContext, detail: number): Encoded {
    const own = new InstanceList();
    let hasPieces = false;
    try {
      hasPieces = encodeGroup(group, own, context);
    } catch (error) {
      // Only this drawing is missing then. It is kept like any other, so it reports this once.
      own.clear();
      reportError(error);
    }
    const pictures = textsOf(group).map((text) => this.#atlas.pictureOf(text));
    const versions = pictures.map(({ version }) => version);
    const encoded = {
      data: own.bytes.slice(),
      runs: own.runs,
      pictures,
      versions,
      detail: hasPieces ? detail : null,
    };
    this.#encoded.set(group, encoded);
    return encoded;
  }

  #contextFor(palette: Palette, detail: number): EncodeContext {
    return {
      palette,
      tolerance: CURVE_TOLERANCE / detail,
      origin: this.#origin,
      tilesOf: (text) => this.#atlas.pictureOf(text).tiles,
    };
  }
}

/** What curves are cut for. It only changes when the size on the screen has doubled or halved. */
function detailOf({ scale }: PixelView): number {
  return Math.min(FINEST_DETAIL, 2 ** Math.ceil(Math.log2(scale)));
}

/** Whether pieces of curves suit a detail, or are at least good enough for a rough picture. */
function isCutWell(cut: number | null, detail: number, isRough: boolean): boolean {
  if (cut === null || cut === detail) return true;
  return isRough && cut * COARSER_FOR_NOW >= detail;
}

function isCurrent({ pictures, versions }: Encoded): boolean {
  return pictures.every(({ version }, index) => version === versions[index]);
}

function textsOf(group: DrawGroup): LaidOutText[] {
  return group.items.flatMap((item) => (item.type === 'text' ? [item.text] : []));
}

interface VisibleGroup {
  readonly group: DrawGroup;
  /** Of its layer. */
  readonly offset: Point;
}

function* itemsOf(
  visible: readonly VisibleGroup[],
): Generator<{ readonly item: DrawItem; readonly matrix: Matrix; readonly offset: Point }> {
  for (const { group, offset } of visible) {
    for (const item of group.items) yield { item, matrix: group.matrix, offset };
  }
}

/** Drawings that can be seen at least partly. */
function visibleGroups(layers: readonly Layer[], view: PixelView): VisibleGroup[] {
  const area = {
    x: -view.origin.x / view.scale,
    y: -view.origin.y / view.scale,
    width: view.width / view.scale,
    height: view.height / view.scale,
  };
  return layers.flatMap(({ groups, offset }) => {
    const own = moved(area, { x: -offset.x, y: -offset.y });
    return groups.flatMap((group) => (intersects(group.bounds, own) ? { group, offset } : []));
  });
}

function* textsIn(
  visible: readonly VisibleGroup[],
  view: PixelView,
  palette: Palette,
): Generator<TextRequest> {
  const zoom = view.scale / view.pixelRatio;
  for (const { item, matrix, offset } of itemsOf(visible)) {
    if (item.type !== 'text' || item.text.layout.lines.length === 0) continue;
    if (largestSizeIn(item.text.layout) * item.scale * zoom < SMALLEST_READABLE) continue;
    const [, slope, , , x, y] = placedAt(matrix, item);
    const at = { x: x + offset.x, y: y + offset.y };
    const isTurned = slope !== 0;
    // Turned letters never lie on whole pixels, so their picture can stay the same everywhere.
    const onPixel = (value: number): number => Math.round(value * view.scale) / view.scale;
    yield {
      text: item.text,
      color: palette.css(item.color),
      inkOf: (color) => palette.css(inkWithin(item.color, color)),
      x: isTurned ? onPixel(at.x) : at.x,
      y: isTurned ? onPixel(at.y) : at.y,
      scale: item.scale,
      isWhole: isTurned,
    };
  }
}
