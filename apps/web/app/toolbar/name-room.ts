import { nextTick, onMounted, readonly, shallowRef, watch, type Ref } from 'vue';

/**
 * Width a bar needs up to its last button, however far it is scrolled. The button itself stays in sight
 * wherever it belongs, so what stands before it tells its place.
 */
function widthUpTo(last: HTMLElement, bar: HTMLElement): number {
  const before = last.previousElementSibling ?? last;
  const [outer, inner] = [bar.getBoundingClientRect(), before.getBoundingClientRect()];
  const { direction, columnGap } = getComputedStyle(bar);
  const end = direction === 'rtl' ? outer.right - inner.left : inner.right - outer.left;
  return end + Math.abs(bar.scrollLeft) + Number.parseFloat(columnGap) + last.offsetWidth;
}

/**
 * Whether names below the tools have to go, as they would push the last button out of its place. Measures with the names shown,
 * before the next picture, whenever something changes that their room depends on. A finger can only read
 * them, while a mouse shows them on pointing, so with a finger the bar scrolls instead.
 */
export function useNameRoom(
  bar: Readonly<Ref<HTMLElement | null>>,
  last: Readonly<Ref<HTMLElement | null>>,
  dependsOn: () => readonly unknown[],
): Readonly<Ref<boolean>> {
  const lacksRoom = shallowRef(false);

  async function measure(): Promise<void> {
    lacksRoom.value = false;
    await nextTick();
    const isTouch = matchMedia('(pointer: coarse)').matches;
    if (isTouch || bar.value === null || last.value === null) return;
    lacksRoom.value = widthUpTo(last.value, bar.value) > bar.value.clientWidth;
  }

  onMounted(measure);
  watch(dependsOn, measure, { flush: 'post' });
  return readonly(lacksRoom);
}
