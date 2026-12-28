/** Enough for everything in view, also on a large screen. */
const atOnce = 40;
/** Afterwards one after the other. The server accepts 300 requests in a minute, for everything. */
const pauseMs = 500;

export interface PictureQueue {
  /** Calls back when it is the turn of this picture. Returns how to leave the queue before that. */
  add: (load: () => void) => () => void;
}

/** Spreads the requests for pictures, because each tile has one of its own. */
export function createPictureQueue(): PictureQueue {
  const waiting = new Set<() => void>();
  let free = atOnce;
  let timer: ReturnType<typeof setInterval> | undefined;

  function next(): void {
    const [load] = waiting;
    if (load !== undefined) {
      waiting.delete(load);
      load();
      return;
    }
    free += 1;
    if (free < atOnce) return;
    clearInterval(timer);
    timer = undefined;
  }

  return {
    add: (load) => {
      timer ??= setInterval(next, pauseMs);
      // A function of its own, because the same one could be added twice.
      const turn = (): void => {
        load();
      };
      if (free > 0) {
        free -= 1;
        turn();
        return () => undefined;
      }
      waiting.add(turn);
      return () => {
        waiting.delete(turn);
      };
    },
  };
}

/** One for all pages, because the limit counts for the person. */
export const pictureQueue = createPictureQueue();
