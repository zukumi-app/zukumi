/** What a page notes while it opens a board, in milliseconds since the navigation. */
export interface Opening {
  /** Notes are on the canvas. */
  notesAt: number | null;
  toolbarAt: number | null;
  /** The server has answered on the live connection. */
  liveAt: number | null;
  /** The canvas was drawn for the last time, so all texts are there and sharp. */
  drawnAt: number;
  /** How often it was drawn. */
  draws: number;
  /** The page was last too busy to react. */
  busyUntil: number;
}

declare global {
  interface Window {
    opening: Opening;
  }
}

/** Runs in the page before anything else and therefore has to be complete in itself. */
export function observeOpening(): void {
  const opening: Opening = {
    notesAt: null,
    toolbarAt: null,
    liveAt: null,
    drawnAt: 0,
    draws: 0,
    busyUntil: 0,
  };
  window.opening = opening;

  /** One line of the picture, from edge to edge. */
  const colouredIn = (
    gl: WebGL2RenderingContext,
    [x, y, width, height]: readonly [x: number, y: number, width: number, height: number],
  ): number => {
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let coloured = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const color = pixels.subarray(index, index + 3);
      // The empty board is nearly grey, notes are not.
      if (Math.max(...color) - Math.min(...color) > 60) coloured += 1;
    }
    return coloured;
  };
  // Several lines each way, because a single one can run through a gap or only through pale colours.
  const showsNotes = (gl: WebGL2RenderingContext): boolean => {
    const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
    return [0.3, 0.4, 0.5, 0.6, 0.7].some(
      (share) =>
        colouredIn(gl, [0, Math.floor(height * share), width, 1]) > 10 ||
        colouredIn(gl, [Math.floor(width * share), 0, 1, height]) > 10,
    );
  };

  const { prototype } = WebGL2RenderingContext;
  const draw = Reflect.get(prototype, 'drawArraysInstanced');
  prototype.drawArraysInstanced = function (...parameters) {
    draw.apply(this, parameters);
    if (opening.notesAt === null && showsNotes(this)) opening.notesAt = performance.now();
    opening.drawnAt = performance.now();
    opening.draws += 1;
  };
}

/** The same for everything beside the canvas. */
export function observeSurroundings(): void {
  window.WebSocket = new Proxy(window.WebSocket, {
    construct: (target, parameters: ConstructorParameters<typeof WebSocket>) => {
      const socket = new target(...parameters);
      socket.addEventListener(
        'message',
        () => {
          window.opening.liveAt ??= performance.now();
        },
        {
          once: true,
        },
      );
      return socket;
    },
  });

  const toolbar = new MutationObserver(() => {
    if (document.querySelector('[data-area="toolbar"]') === null) return;
    window.opening.toolbarAt = performance.now();
    toolbar.disconnect();
  });
  toolbar.observe(document, { childList: true, subtree: true });

  // Only reports tasks above 50 ms, below which nobody notices a delay.
  new PerformanceObserver((list) => {
    for (const { startTime, duration } of list.getEntries()) {
      const { opening } = window;
      opening.busyUntil = Math.max(opening.busyUntil, startTime + duration);
    }
  }).observe({ type: 'longtask', buffered: true });
}

/** Whether everything has arrived and nothing has happened for a while. */
export function hasSettled(): boolean {
  const { notesAt, toolbarAt, liveAt, drawnAt, busyUntil } = window.opening;
  const isComplete = notesAt !== null && toolbarAt !== null && liveAt !== null;
  return isComplete && performance.now() - Math.max(drawnAt, busyUntil, liveAt) > 1_500;
}
