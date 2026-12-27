import { onMounted, type Ref } from 'vue';

/**
 * Puts the focus into the first field in the same step in which it appears, so that no key can reach
 * the board in between.
 */
export function useFocusFirst(root: Readonly<Ref<HTMLElement | null>>): void {
  onMounted(() => {
    root.value?.querySelector<HTMLElement>('input, textarea')?.focus();
  });
}
