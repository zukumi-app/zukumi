import type { Id, Point } from '@zukumi/model';
import type { EngineSettings } from '../contract.ts';
import { clamp } from '../geometry.ts';
import type { Device, PointerInput, PointerPlace } from '../tools/tool.ts';
import { objectOf } from './mirror.ts';

export interface PointerHandlers {
  readonly settings: () => Pick<EngineSettings, 'wheel' | 'addKey'>;
  pointer(input: PointerInput): void;
  /** The browser has taken a pointer away. */
  lose(pointer: number): void;
  /** Null when the pointer has left. */
  hover(at: Point | null, device: Device, exact: boolean, time: number): void;
  scroll(by: Point): void;
  zoom(factor: number, anchor: Point): void;
  /**
   * Asked for with the keyboard, or in another way than with the right button. Without a place, but
   * with the object if it was asked for there.
   */
  menu(at: Point | null, object: Id | null): void;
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
interface TrackpadGesture extends UIEvent {
  readonly scale: number;
  readonly clientX: number;
  readonly clientY: number;
}

/**
 * Translates the events of the browser. Scrolling is watched on the host, because a writing field
 * may lie over the canvas.
 */
export function listenToPointers(
  host: HTMLElement,
  root: HTMLElement,
  handlers: PointerHandlers,
): () => void {
  const listening = new AbortController();
  const { signal } = listening;
  let lastPress: { at: Point; time: number; clicks: number } | null = null;
  let pressedButton: number | null = null;
  let lastScale = 1;
  /** The key itself, as browsers also report two fingers on a trackpad as a wheel with Ctrl. */
  let isControlHeld = false;
  /** Where the pointer is, null while it is elsewhere. */
  let lastPlace: PointerInput | null = null;

  const pointOf = (event: { clientX: number; clientY: number }): Point => {
    const { left, top } = root.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };

  const countClicks = (at: Point, time: number, device: Device): number => {
    const isRepeated =
      lastPress !== null &&
      time - lastPress.time < LONGEST_DOUBLE_CLICK &&
      Math.hypot(at.x - lastPress.at.x, at.y - lastPress.at.y) < DOUBLE_CLICK_DISTANCE[device];
    const clicks = isRepeated ? (lastPress?.clicks ?? 0) + 1 : 1;
    lastPress = { at, time, clicks };
    return clicks;
  };

  /** Browsers report a quick pointer only once per picture, with all the places in between. */
  const trailOf = (event: PointerEvent): PointerPlace[] => {
    // Missing in some browsers, and everywhere on pages without encryption.
    const events = 'getCoalescedEvents' in event ? event.getCoalescedEvents() : [];
    return (events.length === 0 ? [event] : events).map((each) => ({
      at: pointOf(each),
      // Only a pen really knows.
      pressure: each.pointerType === 'pen' ? each.pressure : USUAL_PRESSURE,
    }));
  };

  const isExact = (event: PointerEvent | KeyboardEvent): boolean =>
    handlers.settings().addKey === 'meta' ? event.metaKey : event.ctrlKey;

  const inputOf = (event: PointerEvent, type: PointerInput['type']): PointerInput => {
    const at = pointOf(event);
    const device = deviceOf(event);
    const clicks =
      type === 'down' ? countClicks(at, event.timeStamp, device) : (lastPress?.clicks ?? 1);
    return {
      type,
      device,
      at,
      trail: trailOf(event),
      clicks,
      pointer: event.pointerId,
      button: event.button,
      shift: event.shiftKey,
      exact: isExact(event),
      alt: event.altKey,
      adds: event.shiftKey || isExact(event),
      time: event.timeStamp,
    };
  };

  /** A key counts at once, also while the pointer rests. */
  const applyKeys = (event: KeyboardEvent): void => {
    if (lastPlace === null) return;
    const { shiftKey: shift, altKey: alt, timeStamp: time } = event;
    const exact = isExact(event);
    const { at, device } = lastPlace;
    const isSame = shift === lastPlace.shift && exact === lastPlace.exact && alt === lastPlace.alt;
    if (isSame) return;
    const keys = { shift, exact, alt, adds: shift || exact };
    lastPlace = { ...lastPlace, ...keys, type: 'move', trail: [], time };
    handlers.hover(at, device, exact, time);
    handlers.pointer(lastPlace);
  };

  const on = <K extends keyof HTMLElementEventMap>(
    element: HTMLElement,
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
  ): void => {
    element.addEventListener(type, listener, { signal, passive: false });
  };

  // Whatever the person does in between ends a double click.
  root.ownerDocument.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.composedPath().includes(root)) lastPress = null;
    },
    { signal, capture: true },
  );
  root.ownerDocument.addEventListener(
    'keydown',
    (event) => {
      isControlHeld = event.ctrlKey;
      if (!event.repeat) lastPress = null;
      applyKeys(event);
    },
    { signal, capture: true },
  );
  root.ownerDocument.addEventListener(
    'keyup',
    (event) => {
      isControlHeld = event.ctrlKey;
      applyKeys(event);
    },
    { signal, capture: true },
  );
  on(root, 'pointerdown', (event) => {
    // Events of the canvas also arrive if the pointer leaves it during a gesture.
    root.setPointerCapture(event.pointerId);
    pressedButton = event.button;
    lastPlace = inputOf(event, 'down');
    handlers.pointer(lastPlace);
  });
  on(root, 'pointermove', (event) => {
    // The key may have been pressed or released in another window.
    isControlHeld = event.ctrlKey;
    handlers.hover(pointOf(event), deviceOf(event), isExact(event), event.timeStamp);
    lastPlace = inputOf(event, 'move');
    handlers.pointer(lastPlace);
  });
  on(root, 'pointerup', (event) => {
    pressedButton = null;
    const input = inputOf(event, 'up');
    // Only a mouse stays above the board.
    lastPlace = input.device === 'mouse' ? input : null;
    handlers.pointer(input);
    if (lastPlace === null) handlers.hover(null, input.device, false, event.timeStamp);
  });
  on(root, 'pointercancel', (event) => {
    pressedButton = null;
    lastPlace = null;
    handlers.lose(event.pointerId);
    handlers.hover(null, deviceOf(event), false, event.timeStamp);
  });
  on(root, 'pointerleave', (event) => {
    lastPlace = null;
    handlers.hover(null, deviceOf(event), false, event.timeStamp);
  });
  on(root, 'contextmenu', (event) => {
    event.preventDefault();
    // The right button opens the menu on release, and a finger by resting.
    const isHandled = pressedButton === 2 || event.pointerType === 'touch';
    if (isHandled) return;
    // Screen readers ask for the menu of an element without pressing anything.
    if (pressedButton === null) handlers.menu(null, objectOf(event.target));
    else handlers.menu(pointOf(event), null);
  });
  on(host, 'wheel', (event) => {
    event.preventDefault();
    const unit = [1, LINE, host.clientHeight][event.deltaMode] ?? 1;
    const [x, y] = [event.deltaX * unit, event.deltaY * unit];
    const isZooming = handlers.settings().wheel === 'zoom' && !event.shiftKey;
    if (event.ctrlKey || event.metaKey || isZooming) {
      const rate = event.ctrlKey && !isControlHeld ? PINCH_ZOOM_RATE : WHEEL_ZOOM_RATE;
      handlers.zoom(limited(Math.exp(-y * rate)), pointOf(event));
    } else {
      const isSideways = event.shiftKey && x === 0;
      handlers.scroll(isSideways ? { x: -y, y: 0 } : { x: -x, y: -y });
    }
  });

  const onTrackpad = (type: string, listener: (event: TrackpadGesture) => void): void => {
    host.addEventListener(
      type,
      (event) => {
        event.preventDefault();
        listener(event as TrackpadGesture);
      },
      { signal, passive: false },
    );
  };
  onTrackpad('gesturestart', ({ scale }) => {
    lastScale = scale;
  });
  onTrackpad('gesturechange', (event) => {
    handlers.zoom(limited(event.scale / lastScale), pointOf(event));
    lastScale = event.scale;
  });

  return () => {
    listening.abort();
  };
}

function deviceOf({ pointerType }: PointerEvent): Device {
  return pointerType === 'touch' || pointerType === 'pen' ? pointerType : 'mouse';
}

function limited(factor: number): number {
  return clamp(factor, 1 / LARGEST_ZOOM_STEP, LARGEST_ZOOM_STEP);
}
