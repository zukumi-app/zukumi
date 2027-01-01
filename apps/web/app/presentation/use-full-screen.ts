import { onScopeDispose, readonly, shallowRef, type Ref } from 'vue';

/** Some browsers leave the full screen first and then still report the same key. */
const samePressMs = 300;

/** The browser itself. It answers late, and the person may have asked for its full screen before. */
function browserScreen(isWanted: () => boolean): {
  enter: () => void;
  leave: () => Promise<void>;
  hasLeft: () => void;
} {
  /** Whether it was entered from here. */
  let isOwn = false;

  async function leave(): Promise<void> {
    if (!isOwn) return;
    isOwn = false;
    if (document.fullscreenElement === null) return;
    // A browser that refuses must not hold back what comes after the slides.
    await document.exitFullscreen().catch(() => undefined);
  }

  return {
    enter: () => {
      if (!document.fullscreenEnabled || document.fullscreenElement !== null) return;
      document.documentElement.requestFullscreen().then(
        () => {
          isOwn = true;
          // The slides may be over by now.
          if (!isWanted()) void leave();
        },
        // Phones refuse this. The page still hides everything of its own.
        () => undefined,
      );
    },
    leave,
    hasLeft: () => {
      isOwn = false;
    },
  };
}

/** Hides everything but the board, and the browser as well where it can. */
export function useFullScreen(): {
  isOn: Readonly<Ref<boolean>>;
  enter: () => void;
  exit: () => void;
  /** Runs something once the page has the size it keeps, which is at once without the full screen. */
  exitBefore: (run: () => void) => void;
  /** Whether a key pressed at this time belongs to leaving the full screen. */
  isLeavingAt: (time: number) => boolean;
} {
  const isOn = shallowRef(false);
  const browser = browserScreen(() => isOn.value);
  let leftAt = -Infinity;

  function enter(): void {
    isOn.value = true;
    browser.enter();
  }

  async function leave(): Promise<void> {
    if (!isOn.value) return;
    isOn.value = false;
    await browser.leave();
  }

  async function exitBefore(run: () => void): Promise<void> {
    await leave();
    // The bars are back with the first picture, and the canvas knows its size with the second.
    requestAnimationFrame(() => {
      requestAnimationFrame(run);
    });
  }

  /** The browser takes the escape key for itself, so this is all the page hears of it. */
  function changed({ timeStamp }: Event): void {
    if (document.fullscreenElement !== null) return;
    browser.hasLeft();
    if (!isOn.value) return;
    isOn.value = false;
    leftAt = timeStamp;
  }

  document.addEventListener('fullscreenchange', changed);
  onScopeDispose(() => {
    document.removeEventListener('fullscreenchange', changed);
    void leave();
  });
  return {
    isOn: readonly(isOn),
    enter,
    exit: () => void leave(),
    exitBefore: (run) => {
      if (isOn.value) void exitBefore(run);
      else run();
    },
    isLeavingAt: (time) => Math.abs(time - leftAt) < samePressMs,
  };
}
