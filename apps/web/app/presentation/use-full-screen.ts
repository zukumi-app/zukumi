import { onScopeDispose, readonly, shallowRef, type Ref } from 'vue';

/** Some browsers leave the full screen first and then still report the same key. */
const samePressMs = 300;

/** Hides everything but the board, and the browser as well where it can. */
export function useFullScreen(): {
  isOn: Readonly<Ref<boolean>>;
  enter: () => void;
  exit: () => void;
  /** Whether a key pressed at this time belongs to leaving the full screen. */
  isLeavingAt: (time: number) => boolean;
} {
  const isOn = shallowRef(false);
  let leftAt = -Infinity;

  function enter(): void {
    isOn.value = true;
    // Phones refuse this. The page still hides everything of its own.
    if (document.fullscreenEnabled) {
      document.documentElement.requestFullscreen().catch(() => undefined);
    }
  }

  function exit(): void {
    if (!isOn.value) return;
    isOn.value = false;
    if (document.fullscreenElement !== null) void document.exitFullscreen();
  }

  /** The browser takes the escape key for itself, so this is all the page hears of it. */
  function changed({ timeStamp }: Event): void {
    if (document.fullscreenElement !== null || !isOn.value) return;
    isOn.value = false;
    leftAt = timeStamp;
  }

  document.addEventListener('fullscreenchange', changed);
  onScopeDispose(() => {
    document.removeEventListener('fullscreenchange', changed);
    exit();
  });
  return {
    isOn: readonly(isOn),
    enter,
    exit,
    isLeavingAt: (time) => Math.abs(time - leftAt) < samePressMs,
  };
}
