import type { Id, Point } from '@zukumi/model';
import type { EngineSettings } from '../contract.ts';
import { clamp } from '../geometry.ts';
import type { Device, PointerInput, PointerPlace } from '../tools/tool.ts';
import { objectOf } from './mirror.ts';

export interface PointerHandlers {
  readonly settings: () => Pick<EngineSettings, 'wheel' | 'addKey'>;
  pointer: (input: PointerInput) => void;
  /** The browser has taken a pointer away. */
  lose: (pointer: number) => void;
  /** Null when the pointer has left. */
  hover: (at: Point | null, device: Device, exact: boolean, time: number) => void;
  scroll: (by: Point) => void;
  zoom: (factor: number, anchor: Point) => void;
  /**
   * Asked for with the keyboard, or in another way than with the right button. Without a place, but
   * with the object if it was asked for there.
   */
  menu: (at: Point | null, object: Id | null) => void;
}

const WHEEL_ZOOM_RATE = 0.002;
/** In the units in which browsers report two fingers on a trackpad. The board then follows them. */
const PINCH_ZOOM_RATE = 0.01;
const LARGEST_ZOOM_STEP = 1.35;
const LINE = 16;
const USUAL_PRESSURE = 0.5;
const LONGEST_DOUBLE_CLICK = 500;
const DOUBLE_CLICK_DISTANCE: Readonly<Record<Device, number>> = { mouse: 5, pen: 8, touch: 22 };

/** Only Safari has these events for spreading two fingers on a trackpad. */
interface TrackpadGesture {
  readonly scale: number;
  readonly clientX: number;
  readonly clientY: number;
}

type HeldKeys = Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>;
type PlacedEvent = Pick<PointerEvent, 'clientX' | 'clientY' | 'pointerType' | 'pressure'>;

/** What the board reads of a pointer. */
export interface PressEvent
  extends HeldKeys, PlacedEvent, Pick<PointerEvent, 'button' | 'pointerId' | 'timeStamp'> {
  readonly target: object | null;
  readonly preventDefault: () => void;
  /** Missing in some browsers, and everywhere on pages without encryption. */
  readonly getCoalescedEvents?: () => readonly PlacedEvent[];
}

/** What the board reads of anything that happens on the page. */
export interface PageEvent extends HeldKeys {
  readonly timeStamp: number;
  readonly composedPath: () => readonly object[];
  /** Only keys repeat. */
  readonly repeat?: boolean;
}

export type WheelTurn = Omit<HeldKeys, 'altKey'> &
  Pick<WheelEvent, 'clientX' | 'clientY' | 'deltaMode' | 'deltaX' | 'deltaY' | 'preventDefault'>;

export type PressType =
  'contextmenu' | 'pointercancel' | 'pointerdown' | 'pointerleave' | 'pointermove' | 'pointerup';

type Listen<Type, Heard> = (
  type: Type,
  listener: (event: Heard) => void,
  options: AddEventListenerOptions,
) => void;

/** Where the canvas begins on the page. */
interface Corner {
  readonly left: number;
  readonly top: number;
}

/** The element of the canvas, as far as pointers are concerned. */
export interface PointerRoot {
  readonly ownerDocument: {
    readonly addEventListener: Listen<'keydown' | 'keyup' | 'pointerdown', PageEvent>;
  };
  readonly style: { cursor: string };
  readonly setPointerCapture: (pointer: number) => void;
  readonly getBoundingClientRect: () => Corner;
  readonly addEventListener: Listen<PressType, PressEvent>;
}

/** The element around the canvas, on which scrolling is watched. */
export interface WheelHost {
  readonly clientHeight: number;
  readonly addEventListener: Listen<'wheel', WheelTurn> &
    Listen<'gesturechange' | 'gesturestart', Pick<Event, 'preventDefault'>>;
}

/** The keys that change what a pointer does. */
type Keys = Pick<PointerInput, 'shift' | 'exact' | 'alt' | 'adds'>;

/**
 * Translates the events of the browser. Scrolling is watched on the host, because a writing field
 * may lie over the canvas. The result ends it.
 */
export function listenToPointers(
  host: WheelHost,
  root: PointerRoot,
  handlers: PointerHandlers,
): () => void {
  const listening = new AbortController();
  const listener = new PointerListener(root, handlers);
  listener.watchKeys(root.ownerDocument, listening.signal);
  listener.watchPointer(listening.signal);
  listener.watchWheel(host, listening.signal);
  listener.watchTrackpad(host, listening.signal);
  return () => {
    listening.abort();
  };
}

class PointerListener {
  readonly #root: PointerRoot;
  readonly #handlers: PointerHandlers;
  #lastPress: { readonly at: Point; readonly time: number; readonly clicks: number } | null = null;
  #pressedButton: number | null = null;
  /** The key itself, as browsers also report two fingers on a trackpad as a wheel with Ctrl. */
  #isControlHeld = false;
  /** Where the pointer is, null while it is elsewhere. */
  #lastPlace: PointerInput | null = null;

  constructor(root: PointerRoot, handlers: PointerHandlers) {
    this.#root = root;
    this.#handlers = handlers;
  }

  watchKeys(document: PointerRoot['ownerDocument'], signal: AbortSignal): void {
    const always = { signal, capture: true };
    // Whatever the person does in between ends a double click.
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (!event.composedPath().includes(this.#root)) this.#lastPress = null;
      },
      always,
    );
    document.addEventListener(
      'keydown',
      (event) => {
        this.#isControlHeld = event.ctrlKey;
        if (event.repeat !== true) this.#lastPress = null;
        this.#applyKeys(event);
      },
      always,
    );
    document.addEventListener(
      'keyup',
      (event) => {
        this.#isControlHeld = event.ctrlKey;
        this.#applyKeys(event);
      },
      always,
    );
  }

  watchPointer(signal: AbortSignal): void {
    const root = this.#root;
    const options = { signal, passive: false };
    const on = (
      type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
      act: (event: PressEvent) => void,
    ): void => {
      root.addEventListener(type, act, options);
    };
    on('pointerdown', (event) => {
      this.#press(event);
    });
    on('pointermove', (event) => {
      this.#move(event);
    });
    on('pointerup', (event) => {
      this.#release(event);
    });
    on('pointercancel', (event) => {
      this.#pressedButton = null;
      this.#lastPlace = null;
      this.#handlers.lose(event.pointerId);
      this.#handlers.hover(null, deviceOf(event), false, event.timeStamp);
    });
    root.addEventListener(
      'pointerleave',
      (event) => {
        this.#lastPlace = null;
        this.#handlers.hover(null, deviceOf(event), false, event.timeStamp);
      },
      options,
    );
    root.addEventListener(
      'contextmenu',
      (event) => {
        this.#askForMenu(event);
      },
      options,
    );
  }

  watchWheel(host: WheelHost, signal: AbortSignal): void {
    host.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const unit = [1, LINE][event.deltaMode] ?? host.clientHeight;
        this.#turnWheel(event, { x: event.deltaX * unit, y: event.deltaY * unit });
      },
      { signal, passive: false },
    );
  }

  watchTrackpad(host: WheelHost, signal: AbortSignal): void {
    let lastScale = 1;
    const on = (
      type: 'gesturechange' | 'gesturestart',
      act: (event: TrackpadGesture) => void,
    ): void => {
      host.addEventListener(
        type,
        (event) => {
          event.preventDefault();
          if (isTrackpadGesture(event)) act(event);
        },
        { signal, passive: false },
      );
    };
    on('gesturestart', ({ scale }) => {
      lastScale = scale;
    });
    on('gesturechange', (event) => {
      this.#handlers.zoom(limited(event.scale / lastScale), pointOn(this.#corner, event));
      lastScale = event.scale;
    });
  }

  #press(event: PressEvent): void {
    // Events of the canvas also arrive if the pointer leaves it during a gesture.
    this.#root.setPointerCapture(event.pointerId);
    this.#pressedButton = event.button;
    this.#lastPlace = this.#inputOf(event, 'down');
    this.#handlers.pointer(this.#lastPlace);
  }

  #move(event: PressEvent): void {
    // The key may have been pressed or released in another window.
    this.#isControlHeld = event.ctrlKey;
    const input = this.#inputOf(event, 'move');
    this.#handlers.hover(input.at, input.device, input.exact, event.timeStamp);
    this.#lastPlace = input;
    this.#handlers.pointer(input);
  }

  #release(event: PressEvent): void {
    this.#pressedButton = null;
    const input = this.#inputOf(event, 'up');
    // Only a mouse stays above the board.
    const isAbove = input.device === 'mouse';
    this.#lastPlace = isAbove ? input : null;
    this.#handlers.pointer(input);
    if (!isAbove) this.#handlers.hover(null, input.device, false, event.timeStamp);
  }

  #askForMenu(event: PressEvent): void {
    event.preventDefault();
    // The right button opens the menu on release, and a finger by resting.
    const isHandled = this.#pressedButton === 2 || event.pointerType === 'touch';
    if (isHandled) return;
    // Screen readers ask for the menu of an element without pressing anything.
    if (this.#pressedButton === null) this.#handlers.menu(null, objectOf(event.target));
    else this.#handlers.menu(pointOn(this.#corner, event), null);
  }

  #turnWheel(event: WheelTurn, { x, y }: Point): void {
    const isZooming = this.#handlers.settings().wheel === 'zoom' && !event.shiftKey;
    if (event.ctrlKey || event.metaKey || isZooming) {
      const isPinching = event.ctrlKey && !this.#isControlHeld;
      const rate = isPinching ? PINCH_ZOOM_RATE : WHEEL_ZOOM_RATE;
      this.#handlers.zoom(limited(Math.exp(-y * rate)), pointOn(this.#corner, event));
      return;
    }
    const isSideways = event.shiftKey && x === 0;
    this.#handlers.scroll(isSideways ? { x: -y, y: 0 } : { x: -x, y: -y });
  }

  /** A key counts at once, also while the pointer rests. */
  #applyKeys(event: PageEvent): void {
    const last = this.#lastPlace;
    if (last === null) return;
    const keys = this.#keysOf(event);
    if (keys.shift === last.shift && keys.exact === last.exact && keys.alt === last.alt) return;
    const time = event.timeStamp;
    const input: PointerInput = { ...last, ...keys, type: 'move', trail: [], time };
    this.#lastPlace = input;
    this.#handlers.hover(last.at, last.device, keys.exact, time);
    this.#handlers.pointer(input);
  }

  #inputOf(event: PressEvent, type: PointerInput['type']): PointerInput {
    const corner = this.#corner;
    const at = pointOn(corner, event);
    const device = deviceOf(event);
    const clicks =
      type === 'down'
        ? this.#countClicks(at, event.timeStamp, device)
        : (this.#lastPress?.clicks ?? 1);
    return {
      type,
      device,
      at,
      trail: trailOf(event, corner),
      clicks,
      pointer: event.pointerId,
      button: event.button,
      ...this.#keysOf(event),
      time: event.timeStamp,
    };
  }

  #keysOf(event: HeldKeys): Keys {
    const { shiftKey: shift, altKey: alt } = event;
    const exact = this.#handlers.settings().addKey === 'meta' ? event.metaKey : event.ctrlKey;
    return { shift, exact, alt, adds: shift || exact };
  }

  /** Asked for once for each event, because the browser may have to lay out the page for it. */
  get #corner(): Corner {
    return this.#root.getBoundingClientRect();
  }

  #countClicks(at: Point, time: number, device: Device): number {
    const last = this.#lastPress;
    const isRepeated =
      last !== null &&
      time - last.time < LONGEST_DOUBLE_CLICK &&
      Math.hypot(at.x - last.at.x, at.y - last.at.y) < DOUBLE_CLICK_DISTANCE[device];
    const clicks = isRepeated ? last.clicks + 1 : 1;
    this.#lastPress = { at, time, clicks };
    return clicks;
  }
}

function pointOn(
  { left, top }: Corner,
  { clientX, clientY }: Pick<PlacedEvent, 'clientX' | 'clientY'>,
): Point {
  return { x: clientX - left, y: clientY - top };
}

/** Browsers report a quick pointer only once per picture, with all the places in between. */
function trailOf(event: PressEvent, corner: Corner): PointerPlace[] {
  const events = event.getCoalescedEvents?.() ?? [];
  return (events.length === 0 ? [event] : events).map((each) => ({
    at: pointOn(corner, each),
    // Only a pen really knows.
    pressure: each.pointerType === 'pen' ? each.pressure : USUAL_PRESSURE,
  }));
}

function isTrackpadGesture(event: object): event is TrackpadGesture {
  const { scale, clientX, clientY }: Partial<Record<keyof TrackpadGesture, unknown>> = event;
  return [scale, clientX, clientY].every((value) => typeof value === 'number');
}

function deviceOf({ pointerType }: PlacedEvent): Device {
  return pointerType === 'touch' || pointerType === 'pen' ? pointerType : 'mouse';
}

function limited(factor: number): number {
  return clamp(factor, 1 / LARGEST_ZOOM_STEP, LARGEST_ZOOM_STEP);
}
