/** What a page notes while somebody calls everybody, in milliseconds of the wall clock. */
export interface Calling {
  /** When the person has clicked for the last time. */
  clickedAt: number;
  /** The first picture with notes since it was asked for. */
  seenAt: number | null;
  /** Begins to look out for notes. Before, none may be in view. */
  watch: () => void;
  /** Like a tab nobody sees: messages arrive, but the page gets no chance to draw. */
  hide: () => void;
  /** Returns the moment in which the person comes back. */
  show: () => number;
  isWatching: boolean;
  /** That of the browser, which also works while the page counts as hidden. */
  nextFrame: (callback: FrameRequestCallback) => number;
}

declare global {
  interface Window {
    calling: Calling;
  }
}

/** Runs in the page before anything else and therefore has to be complete in itself. */
export function observeCalls(): void {
  const now = (): number => performance.timeOrigin + performance.now();
  const nextFrame = window.requestAnimationFrame.bind(window);
  const cancelFrame = window.cancelAnimationFrame.bind(window);
  const waiting = new Map<number, FrameRequestCallback>();
  let isHidden = false;
  let lastId = 0;

  window.requestAnimationFrame = (callback) => {
    if (!isHidden) return nextFrame(callback);
    // Negative, so that it is none of the browser.
    lastId -= 1;
    waiting.set(lastId, callback);
    return lastId;
  };
  window.cancelAnimationFrame = (id) => {
    if (!waiting.delete(id)) cancelFrame(id);
  };
  const setHidden = (hidden: boolean): void => {
    isHidden = hidden;
    const state = { value: hidden ? 'hidden' : 'visible', configurable: true };
    Object.defineProperty(document, 'visibilityState', state);
    Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  };

  const calling: Calling = {
    isWatching: false,
    nextFrame,
    clickedAt: 0,
    seenAt: null,
    watch: () => {
      calling.seenAt = null;
      calling.isWatching = true;
    },
    hide: () => {
      setHidden(true);
    },
    show: () => {
      const shownAt = now();
      setHidden(false);
      for (const callback of waiting.values()) nextFrame(callback);
      waiting.clear();
      return shownAt;
    },
  };
  window.calling = calling;
  const noteClick = ({ timeStamp }: MouseEvent): void => {
    calling.clickedAt = performance.timeOrigin + timeStamp;
  };
  document.addEventListener('click', noteClick, { capture: true });
}

/** The same for the first picture with notes. */
export function observePictures(): void {
  const showsNotes = (gl: WebGL2RenderingContext): boolean => {
    const width = gl.drawingBufferWidth;
    const pixels = new Uint8Array(width * 4);
    const middle = Math.floor(gl.drawingBufferHeight / 2);
    gl.readPixels(0, middle, width, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let coloured = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const color = pixels.subarray(index, index + 3);
      // The empty board is nearly grey, notes are not.
      if (Math.max(...color) - Math.min(...color) > 60) coloured += 1;
    }
    return coloured > 10;
  };
  const { prototype } = WebGL2RenderingContext;
  const draw = Reflect.get(prototype, 'drawArraysInstanced');
  prototype.drawArraysInstanced = function (...parameters) {
    draw.apply(this, parameters);
    const { calling } = window;
    if (!calling.isWatching || !showsNotes(this)) return;
    calling.isWatching = false;
    // The person sees a picture at the earliest when the next one begins.
    calling.nextFrame(() => {
      calling.seenAt = performance.timeOrigin + performance.now();
    });
  };
}
