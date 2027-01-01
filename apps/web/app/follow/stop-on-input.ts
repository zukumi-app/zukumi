import type { Gathering } from './gathering';

const inputs = ['pointerdown', 'wheel', 'keydown'] as const;

/** Whoever touches the board or a key goes their own way again. */
export function useStopOnInput({ isLed, stop }: Pick<Gathering, 'isLed' | 'stop'>): void {
  function listen(isOn: boolean): void {
    for (const input of inputs) {
      if (isOn) globalThis.addEventListener(input, stop, { capture: true, passive: true });
      else globalThis.removeEventListener(input, stop, { capture: true });
    }
  }
  watch(isLed, listen, { immediate: true });
  onBeforeUnmount(() => {
    listen(false);
  });
}
