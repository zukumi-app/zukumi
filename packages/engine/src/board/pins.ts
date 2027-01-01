import { tokens } from '@zukumi/design';
import type { Id, Point, Rect } from '@zukumi/model';
import type { Pin, Theme } from '../contract.ts';
import type { Size } from '../geometry.ts';
import { fontStack } from '../text/index.ts';
import type { Sign } from './sign.ts';

/** CSS pixels. All pins are equally wide, so that several fit in a row without measuring them. */
const WIDTH = 32;
const HEIGHT = 28;
const GAP = 4;
/** Added on every side where fingers have to hit it. */
const FINGER_ROOM = 8;

interface ShownPin {
  readonly sign: Sign;
  pin: Pin;
}

/** Signs that people can press, at objects or at places of the board. */
export class Pins {
  readonly #layer: Sign;
  readonly #press: (pin: Id) => void;
  readonly #room: number;
  readonly #shown = new Map<Id, ShownPin>();

  constructor(host: Sign, isForFingers: boolean, press: (pin: Id) => void) {
    this.#layer = host.add('position:absolute;inset:0;overflow:hidden;pointer-events:none;');
    this.#press = press;
    this.#room = isForFingers ? FINGER_ROOM : 0;
  }

  update(pins: readonly Pin[], theme: Theme): void {
    const kept = new Set(pins.map(({ id }) => id));
    for (const [id, { sign }] of this.#shown) {
      if (kept.has(id)) continue;
      sign.element.remove();
      this.#shown.delete(id);
    }
    for (const pin of pins) {
      const known = this.#shown.get(pin.id);
      const sign = known?.sign ?? this.#create(pin.id);
      this.#shown.set(pin.id, { sign, pin });
      decorate(sign, pin, theme);
    }
  }

  /** Follows the objects. Several at the same object stand in a row. */
  place(
    rectOf: (object: Id) => Rect | null,
    toScreen: (point: Point) => Point,
    { size, zoom }: { readonly size: Size; readonly zoom: number },
    isUncovered: (place: Rect) => boolean = () => true,
  ): void {
    const taken = new Map<Id, number>();
    const nextShift = (object: Id): number => {
      const before = taken.get(object) ?? 0;
      taken.set(object, before + 1);
      return before * (WIDTH + GAP);
    };
    for (const { sign, pin } of this.#shown.values()) {
      const { element } = sign;
      const tip = tipOf(pin, rectOf);
      if (tip === null || !isUncovered({ ...tip, width: 0, height: 0 })) {
        element.style.display = 'none';
        continue;
      }
      const at = toScreen(tip);
      const shift = pin.anchor.type === 'object' ? nextShift(pin.anchor.object) : 0;
      const [x, y] = [at.x + shift, at.y - HEIGHT];
      const [width, height] = [WIDTH / zoom, HEIGHT / zoom];
      const plate = { x: tip.x + shift / zoom, y: tip.y - height, width, height };
      const isVisible = isWithin({ x, y }, size) && isUncovered(plate);
      element.style.display = isVisible ? 'block' : 'none';
      if (!isVisible) continue;
      const [left, top] = [x - this.#room, y - this.#room];
      element.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
    }
  }

  destroy(): void {
    this.#layer.element.remove();
  }

  #create(id: Id): Sign {
    const sign = this.#layer.addButton();
    const { element } = sign;
    element.style.cssText =
      `position:absolute;top:0;left:0;padding:${String(this.#room)}px;` +
      'border:0;background:none;cursor:pointer;pointer-events:auto;';
    element.dataset['pin'] = id;
    element.addEventListener('click', () => {
      this.#press(id);
    });
    return sign;
  }
}

function decorate(sign: Sign, pin: Pin, theme: Theme): void {
  const { element } = sign;
  const { label, isOpen, isUnread } = pin;
  if (element.getAttribute('aria-label') !== label) element.setAttribute('aria-label', label);
  element.setAttribute('aria-expanded', String(isOpen));
  const look = `${pin.sign} ${theme} ${String(isOpen)} ${String(isUnread)}`;
  if (element.dataset['look'] === look) return;
  element.dataset['look'] = look;
  sign.clear();
  const plate = sign.add(plateStyle(theme, isOpen));
  plate.element.textContent = pin.sign;
  if (isUnread) plate.add(dotStyle(theme));
}

function isWithin({ x, y }: Point, { width, height }: Size): boolean {
  return x > -WIDTH && y > -HEIGHT && x < width && y < height;
}

/** The upper right corner of an object, or the place itself. */
function tipOf({ anchor }: Pin, rectOf: (object: Id) => Rect | null): Point | null {
  if (anchor.type === 'point') return anchor.at;
  const rect = rectOf(anchor.object);
  return rect === null ? null : { x: rect.x + rect.width, y: rect.y };
}

const { tiny } = tokens.typography;

/** Round except for the corner that points to the place. */
function plateStyle(theme: Theme, isOpen: boolean): string {
  const scheme = tokens.colors[theme];
  const round = `${String(HEIGHT / 2)}px`;
  return (
    'position:relative;box-sizing:border-box;display:grid;place-items:center;' +
    `width:${String(WIDTH)}px;height:${String(HEIGHT)}px;` +
    `border:1px solid ${scheme.edge};border-radius:${round} ${round} ${round} ${String(tokens.rounded.note)}px;` +
    `background:${isOpen ? scheme.active : scheme.raised};color:${isOpen ? scheme.onActive : scheme.ink};` +
    `box-shadow:0 1px 2px ${scheme.shadowNear};` +
    `font:${String(tiny.fontWeight)} ${String(tiny.fontSize)}px/1 ${fontStack(tiny.fontFamily)};` +
    'font-variant-numeric:tabular-nums;'
  );
}

function dotStyle(theme: Theme): string {
  const scheme = tokens.colors[theme];
  return (
    'position:absolute;top:-3px;right:-3px;width:10px;height:10px;border-radius:50%;' +
    `background:${scheme.signal};box-shadow:0 0 0 2px ${scheme.raised};`
  );
}
