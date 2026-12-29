/** Whatever scrolls or takes text by itself. Two fingers change nothing there. */
const own = '[data-area="panel"], [role="dialog"], [role="menu"], input, textarea, select';

/** What is asked of the canvas. */
interface Canvas {
  readonly contains: (other: Element) => boolean;
  readonly closest: (selector: string) => Pick<Canvas, 'contains'> | null;
  readonly dispatchEvent: (event: Event) => boolean;
}

/**
 * Keeps two fingers on a trackpad from enlarging the page, bars and all, which only leads back where
 * nothing else takes the gesture. Beside the canvas they zoom the board instead. The browser still
 * enlarges the page with its keys and its menu. The result ends it.
 */
export function keepPageSize(canvas: Canvas): () => void {
  const listening = new AbortController();
  const options = { capture: true, passive: false, signal: listening.signal };
  const isEnlarged = (): boolean => (globalThis.visualViewport?.scale ?? 1) > 1;

  /** The copy takes the way of every gesture on the canvas. */
  function pass(event: Event, copy: () => Event): void {
    const { target } = event;
    if (!(target instanceof Element) || canvas.contains(target)) return;
    event.preventDefault();
    const isBeside = canvas.closest('.board-page')?.contains(target) === true;
    if (isBeside && target.closest(own) === null) canvas.dispatchEvent(copy());
  }

  document.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey) return;
      // The browser makes an enlarged page smaller again, also where the canvas would take the gesture.
      if (isEnlarged() && event.deltaY > 0) event.stopImmediatePropagation();
      else pass(event, () => new WheelEvent(event.type, event));
    },
    options,
  );
  // Only Safari has these. On touch screens fingers cause them as well, and those stay as they are.
  if (navigator.maxTouchPoints === 0) {
    for (const type of ['gesturestart', 'gesturechange']) {
      document.addEventListener(
        type,
        (event) => {
          if (isEnlarged()) event.stopImmediatePropagation();
          else pass(event, () => copyOfGesture(event));
        },
        options,
      );
    }
  }
  return () => {
    listening.abort();
  };
}

/** Safari offers no way to make such an event. */
function copyOfGesture(gesture: Event): Event {
  const event: object = gesture;
  const { scale, clientX, clientY }: Partial<Record<'scale' | 'clientX' | 'clientY', unknown>> =
    event;
  return Object.assign(new Event(gesture.type, { cancelable: true }), { scale, clientX, clientY });
}
