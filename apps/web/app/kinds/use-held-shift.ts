import { onBeforeUnmount, shallowRef, type ShallowRef } from 'vue';

/** Whether a person holds Shift, with which a click on the board chooses one more object. */
export function useHeldShift(): Readonly<ShallowRef<boolean>> {
  const isHeld = shallowRef(false);
  const listening = new AbortController();
  // Before anything else can keep the event for itself.
  const options = { capture: true, signal: listening.signal };
  const read = ({ shiftKey }: KeyboardEvent | PointerEvent) => {
    isHeld.value = shiftKey;
  };
  globalThis.addEventListener('keydown', read, options);
  globalThis.addEventListener('keyup', read, options);
  globalThis.addEventListener('pointermove', read, options);
  // Nobody hears of a key that is released in another window.
  globalThis.addEventListener(
    'blur',
    () => {
      isHeld.value = false;
    },
    options,
  );
  onBeforeUnmount(() => {
    listening.abort();
  });
  return isHeld;
}
