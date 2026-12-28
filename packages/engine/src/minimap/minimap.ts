import type { Point, Rect } from '@zukumi/model';
import type { Size } from '../geometry.ts';
import type { ColorName, DrawGroup, DrawItem } from '../kinds/draw-item.ts';
import type { Palette } from '../render/palette.ts';
import { mapViewOf, pointOnBoard, rectOnMap, type MapView } from './map-view.ts';

export interface MapPicture {
  /** From bottom to top. */
  readonly groups: readonly DrawGroup[];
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

/** A small picture of the whole board. Pressing and dragging on it moves the view. */
export class Minimap {
  readonly #canvas: MapCanvas;
  readonly #context: MapPencil | null;
  readonly #events = new AbortController();
  #view: MapView | null = null;
  #isDragging = false;

  /** `onLook` gets the point of the board that should move into the middle. */
  constructor(canvas: MapCanvas, onLook: (center: Point) => void) {
    this.#canvas = canvas;
    this.#context = canvas.getContext('2d');
    const { signal } = this.#events;
    const look = (event: MapPress): void => {
      if (!this.#isDragging || this.#view === null) return;
      onLook(pointOnBoard(this.#view, { x: event.offsetX, y: event.offsetY }));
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
        look(event);
      },
      { signal },
    );
    canvas.addEventListener('pointermove', look, { signal });
    canvas.addEventListener('pointerup', stop, { signal });
    canvas.addEventListener('pointercancel', stop, { signal });
  }

  draw(picture: MapPicture, pixelRatio: number): void {
    if (this.#context === null) return;
    const size = { width: this.#canvas.clientWidth, height: this.#canvas.clientHeight };
    const [width, height] = [size.width * pixelRatio, size.height * pixelRatio].map(Math.round);
    if (this.#canvas.width !== width) this.#canvas.width = width ?? 0;
    if (this.#canvas.height !== height) this.#canvas.height = height ?? 0;
    // While someone drags, the map keeps its scale, otherwise the board would slip away below.
    if (!this.#isDragging || this.#view === null) {
      this.#view = mapViewOf(picture.content, picture.visible, size);
    }
    this.#context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    drawMap(this.#context, picture, this.#view, size);
  }

  destroy(): void {
    this.#events.abort();
  }
}

export function drawMap(
  pencil: Pencil,
  { groups, visible, people, palette }: MapPicture,
  view: MapView,
  size: Size,
): void {
  pencil.clearRect(0, 0, size.width, size.height);
  for (const group of groups) {
    const color = colorOf(group);
    if (color === null) continue;
    const { x, y, width, height } = rectOnMap(view, group.bounds);
    pencil.globalAlpha = group.opacity;
    pencil.fillStyle = palette.css(color);
    pencil.fillRect(x, y, Math.max(SMALLEST_OBJECT, width), Math.max(SMALLEST_OBJECT, height));
  }
  pencil.globalAlpha = 1;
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
  // The edge behind a figure only sets it apart, and on a light board nobody sees it.
  const first = items.find((item) => item.type !== 'path' || item.stroke?.color !== 'person-edge');
  switch (first?.type) {
    case undefined:
    // The rectangle around a line would show an area where there is none.
    case 'ribbon':
      return null;
    case 'path':
      return colorOfPath(first);
    case 'image':
    case 'emoji':
      return 'ink-soft';
    case 'paper':
    case 'text':
      return first.color;
  }
}
