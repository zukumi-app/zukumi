import type { Point, Rect } from '@zukumi/model';
import type { Size } from '../geometry.ts';
import type { ColorName, DrawGroup, DrawItem } from '../kinds/draw-item.ts';
import type { Palette } from '../render/palette.ts';
import { mapViewOf, pointOnBoard, rectOnMap, type MapView } from './map-view.ts';

export interface MapPicture {
  /** Changes whenever the drawings do. */
  readonly revision: number;
  /** From bottom to top. Only asked for when they have to be drawn. */
  readonly groups: () => readonly DrawGroup[];
  /** Around all objects, null on an empty board. */
  readonly content: Rect | null;
  /** The part of the board on the screen. */
  readonly visible: Rect;
  readonly people: readonly { readonly at: Point; readonly color: ColorName }[];
  readonly palette: Pick<Palette, 'css'>;
}

type Pencil = Pick<
  CanvasRenderingContext2D,
  | 'arc'
  | 'beginPath'
  | 'clearRect'
  | 'fill'
  | 'fillRect'
  | 'fillStyle'
  | 'globalAlpha'
  | 'lineWidth'
  | 'strokeRect'
  | 'strokeStyle'
>;

type MapPencil = Pencil & Pick<CanvasRenderingContext2D, 'setTransform'>;

const SMALLEST_OBJECT = 1.5;
const PERSON_RADIUS = 3;
const FRAME_WIDTH = 1.5;

/** What the map reads of a pointer. */
export type MapPress = Pick<PointerEvent, 'button' | 'offsetX' | 'offsetY' | 'pointerId'>;

/** A canvas as far as the map uses it. */
export interface MapCanvas extends Pick<
  HTMLCanvasElement,
  'clientHeight' | 'clientWidth' | 'height' | 'setPointerCapture' | 'width'
> {
  readonly getContext: (kind: '2d') => MapPencil | null;
  readonly addEventListener: (
    type: 'pointercancel' | 'pointerdown' | 'pointermove' | 'pointerup',
    listener: (event: MapPress) => void,
    options: { readonly signal: AbortSignal },
  ) => void;
}

/** Where all objects are drawn, to be laid below people and the view as often as those move. */
interface MapSheet {
  readonly canvas: Pick<MapCanvas, 'height' | 'width'>;
  readonly pencil: MapPencil | null;
  /** Lays the sheet on the map, pixel on pixel. */
  readonly show: () => void;
}

export interface MapSurface {
  readonly canvas: MapCanvas;
  readonly sheet: MapSheet;
}

/** A small picture of the whole board. Pressing and dragging on it moves the view. */
export class Minimap {
  readonly #canvas: MapCanvas;
  readonly #context: MapPencil | null;
  readonly #sheet: MapSheet;
  /** What the objects on the sheet were drawn from. */
  #drawn: readonly unknown[] = [];
  readonly #events = new AbortController();
  #view: MapView | null = null;
  #isDragging = false;

  /** `onLook` gets the point of the board that should move into the middle, and whether by dragging. */
  constructor({ canvas, sheet }: MapSurface, onLook: (center: Point, isDragged: boolean) => void) {
    this.#canvas = canvas;
    this.#context = canvas.getContext('2d');
    this.#sheet = sheet;
    const { signal } = this.#events;
    const look = (event: MapPress, isDragged = true): void => {
      if (!this.#isDragging || this.#view === null) return;
      onLook(pointOnBoard(this.#view, { x: event.offsetX, y: event.offsetY }), isDragged);
    };
    const stop = (): void => {
      this.#isDragging = false;
    };
    canvas.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0) return;
        canvas.setPointerCapture(event.pointerId);
        this.#isDragging = true;
        look(event, false);
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (event) => {
        look(event);
      },
      { signal },
    );
    canvas.addEventListener('pointerup', stop, { signal });
    canvas.addEventListener('pointercancel', stop, { signal });
  }

  draw(picture: MapPicture, pixelRatio: number): void {
    const context = this.#context;
    if (context === null) return;
    const size = { width: this.#canvas.clientWidth, height: this.#canvas.clientHeight };
    const pixels = {
      width: Math.round(size.width * pixelRatio),
      height: Math.round(size.height * pixelRatio),
    };
    resize(this.#canvas, pixels);
    // While someone drags, the map keeps its scale, otherwise the board would slip away below.
    if (!this.#isDragging || this.#view === null) {
      this.#view = mapViewOf(picture.content, picture.visible, size);
    }
    this.#drawSheet(picture, this.#view, pixels, pixelRatio);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, pixels.width, pixels.height);
    // Browsers refuse to lay down a sheet without any room, as on a map that is hidden.
    if (pixels.width > 0 && pixels.height > 0) this.#sheet.show();
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    drawSigns(context, picture, this.#view);
  }

  /** Most movements of the view change nothing about the objects. */
  #drawSheet(picture: MapPicture, view: MapView, pixels: Size, pixelRatio: number): void {
    const { canvas, pencil } = this.#sheet;
    const { scale, origin } = view;
    const { revision, palette } = picture;
    const { width, height } = pixels;
    const causes = [revision, palette, scale, origin.x, origin.y, width, height, pixelRatio];
    if (pencil === null || causes.every((cause, index) => cause === this.#drawn[index])) return;
    this.#drawn = causes;
    resize(canvas, pixels);
    pencil.setTransform(1, 0, 0, 1, 0, 0);
    pencil.clearRect(0, 0, width, height);
    pencil.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    drawObjects(pencil, picture, view);
  }

  destroy(): void {
    this.#events.abort();
  }
}

/** A canvas becomes empty with each new size, even if it is the same. */
function resize(canvas: MapSheet['canvas'], { width, height }: Size): void {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

export function drawObjects(
  pencil: Pencil,
  { groups, palette }: Pick<MapPicture, 'groups' | 'palette'>,
  view: MapView,
): void {
  for (const group of groups()) {
    const color = colorOf(group);
    if (color === null) continue;
    const { x, y, width, height } = rectOnMap(view, group.bounds);
    pencil.globalAlpha = group.opacity;
    pencil.fillStyle = palette.css(color);
    pencil.fillRect(x, y, Math.max(SMALLEST_OBJECT, width), Math.max(SMALLEST_OBJECT, height));
  }
  pencil.globalAlpha = 1;
}

/** Where people are, and what the screen shows. */
export function drawSigns(
  pencil: Pencil,
  { visible, people, palette }: Pick<MapPicture, 'visible' | 'people' | 'palette'>,
  view: MapView,
): void {
  for (const { at, color } of people) {
    const { x, y } = rectOnMap(view, { ...at, width: 0, height: 0 });
    pencil.fillStyle = palette.css(color);
    pencil.beginPath();
    pencil.arc(x, y, PERSON_RADIUS, 0, 2 * Math.PI);
    pencil.fill();
  }
  const frame = rectOnMap(view, visible);
  pencil.strokeStyle = palette.css('selection');
  pencil.lineWidth = FRAME_WIDTH;
  pencil.strokeRect(frame.x, frame.y, frame.width, frame.height);
}

function colorOfPath({ fill, stroke }: Extract<DrawItem, { type: 'path' }>): ColorName | null {
  return fill ?? stroke?.color ?? null;
}

/** The colour people see first: paper or fill, otherwise line or text. */
function colorOf({ items }: DrawGroup): ColorName | null {
  // The edge around a person only sets them apart, and a shadow is no colour of its own.
  const first = items.find(
    (item) =>
      item.type !== 'path' || (item.stroke?.color !== 'person-edge' && item.opacity === undefined),
  );
  switch (first?.type) {
    case undefined:
    // The rectangle around a line would show an area where there is none.
    case 'ribbon':
      return null;
    case 'path':
      return colorOfPath(first);
    case 'image':
    case 'portrait':
    case 'emoji':
      return 'ink-soft';
    case 'paper':
    case 'text':
      return first.color;
  }
}
