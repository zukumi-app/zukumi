import { onBeforeUnmount, onMounted, readonly, shallowRef, type ShallowRef } from 'vue';

/** Height the on-screen keyboard takes away at the lower edge. */
export function useCoveredHeight(): Readonly<ShallowRef<number>> {
  const covered = shallowRef(0);

  function measure(): void {
    const viewport = globalThis.visualViewport;
    if (viewport === null) return;
    covered.value = Math.max(0, globalThis.innerHeight - viewport.height - viewport.offsetTop);
  }

  onMounted(() => {
    measure();
    globalThis.visualViewport?.addEventListener('resize', measure);
    globalThis.visualViewport?.addEventListener('scroll', measure);
  });
  onBeforeUnmount(() => {
    globalThis.visualViewport?.removeEventListener('resize', measure);
    globalThis.visualViewport?.removeEventListener('scroll', measure);
  });
  return readonly(covered);
}
