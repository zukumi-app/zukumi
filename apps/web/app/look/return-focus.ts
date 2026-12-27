import { onBeforeUnmount, onMounted, type Ref } from 'vue';

/**
 * Moves the focus into something that opens beside the board, and back to where it came from once it
 * closes. Whoever has gone on to work somewhere else stays there.
 */
export function useReturnFocus(root: Readonly<Ref<HTMLElement | null>>): void {
  const opener = document.activeElement;
  onMounted(() => {
    // Something inside may have taken it already, for example a field.
    if (root.value?.contains(document.activeElement) === false) {
      root.value.focus({ preventScroll: true });
    }
  });
  onBeforeUnmount(() => {
    const isInside = root.value?.contains(document.activeElement) === true;
    if (isInside && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
  });
}
