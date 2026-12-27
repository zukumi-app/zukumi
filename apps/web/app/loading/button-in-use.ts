/** A click follows the end of a press at once, on touch screens a little later. */
const clickMs = 300;

/** Knows whether somebody is at a button, so that it does not go away between pressing and releasing. */
export function watchUse(): {
  readonly listeners: Readonly<Record<string, () => void>>;
  /** Waits until the button has been clicked or left. */
  untilLeft: () => Promise<void>;
} {
  let isPressed = false;
  let hasFocus = false;
  let goOn = (): void => undefined;

  function check(): void {
    if (!isPressed && !hasFocus) goOn();
  }
  function leave(): void {
    isPressed = false;
    hasFocus = false;
    goOn();
  }
  /** Without a click the press has ended somewhere else. */
  function release(): void {
    setTimeout(() => {
      isPressed = false;
      check();
    }, clickMs);
  }

  return {
    listeners: {
      onPointerdown: () => {
        isPressed = true;
        document.addEventListener('pointerup', release, { once: true });
        document.addEventListener('pointercancel', release, { once: true });
      },
      onFocus: () => {
        hasFocus = true;
      },
      onBlur: () => {
        hasFocus = false;
        check();
      },
      onClick: leave,
    },
    untilLeft: () =>
      new Promise((resolve) => {
        goOn = resolve;
        check();
      }),
  };
}
