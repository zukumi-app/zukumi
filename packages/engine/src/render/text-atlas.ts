import type { AnyInk, Point, Rect } from '@zukumi/model';
import { grow, intersects } from '../geometry.ts';
import type { LaidOutText } from '../kinds/draw-item.ts';
import {
  drawText,
  largestSizeIn,
  linesHeight,
  onPixelGrid,
  type TextMeasure,
} from '../text/index.ts';
import type { FlatCanvas, Pencil } from './pencil.ts';
import { Shelves } from './shelves.ts';

/** Where the board lies on the canvas, in device pixels. */
export interface PixelView {
  /** Device pixels per board unit. */
  readonly scale: number;
  /** Position of the board's zero point. */
  readonly origin: Point;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
}

export interface TextRequest {
  readonly text: LaidOutText;
  readonly color: string;
  /** Value of a colour that only some of the characters have. */
  readonly inkOf: (color: AnyInk) => string;
  /** Top left corner of the text box on the board. */
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  /** Needs all of its parts, because it is turned and may be anywhere. */
  readonly isWhole: boolean;
}

/** A part of a text in the atlas. Positions are board units from the corner of the text box. */
export interface TextTile extends Rect {
  readonly page: number;
  /** Left, top, width, height as shares of the page. */
  readonly texture: readonly [number, number, number, number];
}

/** What the atlas has of a text. The object stays the same while its contents change. */
export interface TextPicture {
  /** Changes with the contents, 0 while there is nothing. */
  readonly version: number;
  readonly tiles: Iterable<TextTile>;
}

interface Picture extends TextPicture {
  version: number;
  tiles: Iterable<TextTile>;
  raster: Raster | null;
}

/** A text drawn for one zoom level and one position between the pixels. */
interface Raster {
  readonly picture: Picture;
  readonly scale: number;
  readonly phase: Point;
  readonly color: string;
  readonly tiles: Map<string, TextTile>;
}

interface Page {
  readonly shelves: Shelves;
  readonly rasters: Set<Raster>;
  /** When a text on it was last visible, and when one was last visible as it should be. */
  lastUsed: number;
  lastSharp: number;
}

export const PAGE_SIDE = 2048;
/** CSS pixels. Below this size bars stand for the text. */
export const SMALLEST_READABLE = 6;
const SHEET_SIDE = 1024;
/** Neighbouring pixels, so that nothing foreign shines in when a tile is scaled. */
const BORDER = 1;
/** Longer texts are cut into tiles, and only the visible ones are drawn. */
const TILE_SIDE = SHEET_SIDE - 2 * BORDER;
/** Room for parts of letters outside their line, in em. */
const OVERHANG = 0.25;
const NEAR_THE_EDGE = 128;
/** The browser only draws when the sheet is handed over. With more texts that would take a whole frame. */
const MOST_TILES_PER_SHEET = 50;
const SAME_PHASE = 1 / 32;

/** Null if the browser does not draw text at all. */
export function textContext(canvas: FlatCanvas): Pencil | null {
  // Its pixels go to the graphics card again and again, so they are better kept in memory.
  return canvas.getContext('2d', { willReadFrequently: true });
}

/** Copies what has been drawn from the corner of the sheet to a place in the atlas. */
export type PutText = (page: number, spot: Point, size: { width: number; height: number }) => void;

/** A tile that is drawn on the sheet, but not in the atlas yet. */
interface Drawn {
  readonly raster: Raster;
  readonly tile: PixelTile;
  readonly spot: Point;
  readonly place: (page: number, corner: Point) => TextTile;
}

/**
 * Keeps texts as pictures. The browser shapes and draws whole lines, the graphics card only copies
 * pixels. Handing over a picture takes far longer than drawing a text, so many texts share a sheet.
 * If the pages are full, the one gives way whose texts nobody has seen for the longest time.
 */
export class TextAtlas {
  /** Rises when a text gets or loses its picture. */
  revision = 0;
  readonly #context: Pencil;
  readonly #put: PutText;
  readonly #measure: TextMeasure;
  readonly #pages: readonly Page[];
  readonly #pictures = new WeakMap<LaidOutText, Picture>();
  readonly #sheet = new Shelves(SHEET_SIDE);
  #drawn: Drawn[] = [];
  #clock = 0;
  #lastVersion = 0;

  /** The canvas has to be in the document, otherwise some browsers smooth letters differently. */
  constructor(canvas: FlatCanvas, measure: TextMeasure, pages: number, put: PutText) {
    canvas.width = SHEET_SIDE;
    canvas.height = SHEET_SIDE;
    const context = textContext(canvas);
    if (context === null) throw new Error('No canvas context for drawing text.');
    this.#context = context;
    this.#measure = measure;
    this.#put = put;
    this.#pages = Array.from({ length: pages }, () => ({
      shelves: new Shelves(PAGE_SIDE),
      rasters: new Set(),
      lastUsed: 0,
      lastSharp: 0,
    }));
  }

  /** From here on, everything asked for counts as visible. */
  beginFrame(): void {
    this.#clock += 1;
  }

  pictureOf(text: LaidOutText): TextPicture {
    return this.#find(text);
  }

  #find(text: LaidOutText): Picture {
    const known = this.#pictures.get(text);
    if (known !== undefined) return known;
    const picture: Picture = { version: 0, tiles: [], raster: null };
    this.#pictures.set(text, picture);
    return picture;
  }

  /** Keeps a visible text from giving way. Returns how good its picture is. */
  look(request: TextRequest, view: PixelView): 'missing' | 'blurred' | 'sharp' {
    const { raster } = this.#find(request.text);
    if (raster === null) return 'missing';
    const isSharp =
      matches(raster, request, view) &&
      visibleTiles(request, view).every(({ key }) => raster.tiles.has(key));
    for (const { page: index } of raster.tiles.values()) {
      const page = this.#pages[index];
      if (page === undefined) continue;
      page.lastUsed = this.#clock;
      if (isSharp) page.lastSharp = this.#clock;
    }
    return isSharp ? 'sharp' : 'blurred';
  }

  /**
   * Draws the visible parts of texts, the first ones first, until the time in milliseconds is used
   * up. Returns whether some are left for the next frame. Without room nothing is left: bars stay
   * in place of the remaining texts until others leave the view.
   */
  draw(requests: readonly TextRequest[], view: PixelView, budget: number): boolean {
    const start = performance.now();
    this.#clearSheet();
    for (const [index, request] of requests.entries()) {
      const isFull = this.#drawn.length >= MOST_TILES_PER_SHEET;
      if (isFull && !this.#handOver()) return false;
      if (performance.now() - start > budget) {
        return this.#handOver() && index < requests.length;
      }
      if (!this.#drawText(request, view)) return false;
    }
    this.#handOver();
    return false;
  }

  /** Returns whether there was room. */
  #drawText(request: TextRequest, view: PixelView): boolean {
    const picture = this.#find(request.text);
    const raster =
      picture.raster !== null && matches(picture.raster, request, view)
        ? picture.raster
        : {
            picture,
            scale: view.scale * request.scale,
            phase: phaseOf(request, view),
            color: request.color,
            tiles: new Map<string, TextTile>(),
          };
    for (const tile of visibleTiles(request, view)) {
      if (raster.tiles.has(tile.key)) continue;
      const { width, height } = sizeWithBorder(tile);
      let spot = this.#sheet.put(width, height);
      if (spot === null) {
        if (!this.#handOver()) return false;
        // An empty sheet has room for every tile.
        spot = this.#sheet.put(width, height) ?? { x: 0, y: 0 };
      }
      this.#paint(request, view, { tile, phase: raster.phase, spot });
      this.#drawn.push({
        raster,
        tile,
        spot,
        place: (page, corner) => toTextTile(tile, { page, spot: corner }, request, view),
      });
    }
    return true;
  }

  #clearSheet(): void {
    this.#sheet.clear();
    this.#drawn = [];
    this.#context.setTransform(1, 0, 0, 1, 0, 0);
    this.#context.clearRect(0, 0, SHEET_SIDE, SHEET_SIDE);
  }

  /** Copies the sheet into the atlas and begins a new one. Returns whether there was room for it. */
  #handOver(): boolean {
    const drawn = this.#drawn;
    if (drawn.length === 0) return true;
    const size = {
      width: Math.max(...drawn.map(({ spot, tile }) => spot.x + sizeWithBorder(tile).width)),
      height: Math.max(...drawn.map(({ spot, tile }) => spot.y + sizeWithBorder(tile).height)),
    };
    const placed = this.#place(size);
    if (placed !== null) {
      const { page, spot: corner } = placed;
      this.#put(page.index, corner, size);
      for (const { raster, tile, spot, place } of drawn) {
        raster.tiles.set(
          tile.key,
          place(page.index, { x: corner.x + spot.x, y: corner.y + spot.y }),
        );
        this.#register(raster, page.page);
      }
      this.revision += 1;
    }
    this.#clearSheet();
    return placed !== null;
  }

  #register(raster: Raster, page: Page): void {
    const { picture } = raster;
    // First, because a page without texts counts as empty.
    page.rasters.add(raster);
    if (picture.raster !== null && picture.raster !== raster) this.#release(picture.raster);
    this.#lastVersion += 1;
    picture.version = this.#lastVersion;
    picture.tiles = [...raster.tiles.values()];
    picture.raster = raster;
  }

  #place(size: {
    width: number;
    height: number;
  }): { page: { index: number; page: Page }; spot: Point } | null {
    for (const [index, page] of this.#pages.entries()) {
      const spot = page.shelves.put(size.width, size.height);
      if (spot === null) continue;
      page.lastUsed = this.#clock;
      page.lastSharp = this.#clock;
      return { page: { index, page }, spot };
    }
    // Rather texts nobody sees than those that have to be drawn again anyway.
    const victim =
      this.#leastRecent(({ lastUsed }) => lastUsed) ??
      this.#leastRecent(({ lastSharp }) => lastSharp);
    if (victim === null) return null;
    this.#empty(victim);
    return this.#place(size);
  }

  /** The page that has not been in use for the longest time, or null if all are in use now. */
  #leastRecent(timeOf: (page: Page) => number): Page | null {
    const page = this.#pages.reduce((a, b) => (timeOf(b) < timeOf(a) ? b : a));
    return timeOf(page) < this.#clock ? page : null;
  }

  /** Gives the room of an outdated picture back once nothing else is on its page. */
  #release(raster: Raster): void {
    for (const page of this.#pages) {
      if (page.rasters.delete(raster) && page.rasters.size === 0) page.shelves.clear();
    }
  }

  #empty(page: Page): void {
    page.shelves.clear();
    for (const raster of [...page.rasters]) {
      raster.picture.version = 0;
      raster.picture.tiles = [];
      raster.picture.raster = null;
      // It may be drawn on right now, and parts of it may be on other pages.
      raster.tiles.clear();
      this.#release(raster);
    }
    this.revision += 1;
  }

  #paint(
    { text, color, inkOf, scale }: TextRequest,
    view: PixelView,
    {
      tile,
      phase,
      spot,
    }: { readonly tile: PixelTile; readonly phase: Point; readonly spot: Point },
  ): void {
    const { width, height } = sizeWithBorder(tile);
    const context = this.#context;
    const pixels = view.scale * scale;
    context.save();
    context.setTransform(1, 0, 0, 1, spot.x, spot.y);
    context.beginPath();
    context.rect(0, 0, width, height);
    context.clip();
    context.setTransform(
      pixels,
      0,
      0,
      pixels,
      spot.x + phase.x - tile.x + BORDER,
      spot.y + phase.y - tile.y + BORDER,
    );
    context.fillStyle = color;
    drawText(context, text.paragraphs, layoutOn(text, view), {
      boxWidth: text.boxWidth,
      pixelRatio: view.pixelRatio,
      measure: this.#measure,
      inkOf,
      hasLetters: text.isWritten !== true,
    });
    context.restore();
  }
}

function layoutOn({ layout }: LaidOutText, { pixelRatio }: PixelView): LaidOutText['layout'] {
  return onPixelGrid(layout, pixelRatio);
}

/** Part of a text in whole device pixels, from the pixel in which the text box begins. */
interface PixelTile extends Rect {
  readonly key: string;
}

function sizeWithBorder({ width, height }: Rect): { width: number; height: number } {
  return { width: width + 2 * BORDER, height: height + 2 * BORDER };
}

/** How far the corner of the text box lies within its pixel. Moving by whole pixels keeps it. */
function phaseOf({ x, y }: TextRequest, { scale }: PixelView): Point {
  return { x: x * scale - Math.floor(x * scale), y: y * scale - Math.floor(y * scale) };
}

function matches(raster: Raster, request: TextRequest, view: PixelView): boolean {
  const phase = phaseOf(request, view);
  return (
    raster.color === request.color &&
    raster.scale === view.scale * request.scale &&
    isSamePhase(raster.phase.x, phase.x) &&
    isSamePhase(raster.phase.y, phase.y)
  );
}

function isSamePhase(a: number, b: number): boolean {
  const distance = Math.abs(a - b);
  return Math.min(distance, 1 - distance) < SAME_PHASE;
}

function visibleTiles(request: TextRequest, view: PixelView): PixelTile[] {
  const phase = phaseOf(request, view);
  const pixels = view.scale * request.scale;
  const { left, top, right, bottom } = extentOf(
    layoutOn(request.text, view),
    request.text.boxWidth,
  );
  const x = Math.floor(phase.x + left * pixels);
  const y = Math.floor(phase.y + top * pixels);
  const width = Math.ceil(phase.x + right * pixels) - x;
  const height = Math.ceil(phase.y + bottom * pixels) - y;
  const canvas = grow(
    {
      x: -Math.floor(request.x * view.scale) - view.origin.x,
      y: -Math.floor(request.y * view.scale) - view.origin.y,
      width: view.width,
      height: view.height,
    },
    NEAR_THE_EDGE,
  );
  const tiles: PixelTile[] = [];
  for (let row = 0; row * TILE_SIDE < height; row += 1) {
    for (let column = 0; column * TILE_SIDE < width; column += 1) {
      const tile = {
        key: `${String(column)} ${String(row)}`,
        x: x + column * TILE_SIDE,
        y: y + row * TILE_SIDE,
        width: Math.min(TILE_SIDE, width - column * TILE_SIDE),
        height: Math.min(TILE_SIDE, height - row * TILE_SIDE),
      };
      if (request.isWhole || intersects(tile, canvas)) tiles.push(tile);
    }
  }
  return tiles;
}

function extentOf(
  layout: LaidOutText['layout'],
  boxWidth: number,
): { left: number; top: number; right: number; bottom: number } {
  const { lines, offsetTop } = layout;
  const margin = OVERHANG * largestSizeIn(layout);
  let left = Infinity;
  let right = -Infinity;
  for (const line of lines) {
    const near = Math.min(line.inset, line.marker?.x ?? line.inset);
    const far = line.inset + line.width;
    left = Math.min(left, line.direction === 'rtl' ? boxWidth - far : near);
    right = Math.max(right, line.direction === 'rtl' ? boxWidth - near : far);
  }
  if (left > right) return { left: 0, top: 0, right: 0, bottom: 0 };
  return {
    left: left - margin,
    right: right + margin,
    top: offsetTop - margin,
    bottom: offsetTop + linesHeight(layout) + margin,
  };
}

function toTextTile(
  tile: PixelTile,
  { page, spot }: { readonly page: number; readonly spot: Point },
  { x, y }: TextRequest,
  { scale }: PixelView,
): TextTile {
  return {
    // The corner of the tile is a whole pixel, the corner of the text box is not.
    x: (Math.floor(x * scale) + tile.x) / scale - x,
    y: (Math.floor(y * scale) + tile.y) / scale - y,
    width: tile.width / scale,
    height: tile.height / scale,
    page,
    texture: [
      (spot.x + BORDER) / PAGE_SIDE,
      (spot.y + BORDER) / PAGE_SIDE,
      tile.width / PAGE_SIDE,
      tile.height / PAGE_SIDE,
    ],
  };
}
