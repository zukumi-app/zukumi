/** Browsers without idle callbacks get a moment for input between two parts instead. */
const pauseMs = 50;

function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(run, { timeout: 2_000 });
    return () => {
      cancelIdleCallback(id);
    };
  }
  const timer = setTimeout(run, pauseMs);
  return () => {
    clearTimeout(timer);
  };
}

/**
 * Loads parts one after the other whenever nothing else is to do, so that they are there before
 * somebody wants them. Returns how to stop.
 */
export function loadInSpareTime(loads: readonly (() => Promise<unknown>)[]): () => void {
  const waiting = [...loads];
  let cancel = (): void => undefined;

  function next(): void {
    const load = waiting.shift();
    if (load === undefined) return;
    // Whoever opens the part loads it again and hears about a failure then.
    void load()
      .catch(() => undefined)
      .then(() => {
        if (waiting.length > 0) cancel = whenIdle(next);
      });
  }

  cancel = whenIdle(next);
  return () => {
    waiting.length = 0;
    cancel();
  };
}
