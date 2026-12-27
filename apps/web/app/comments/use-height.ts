import { onBeforeUnmount, onMounted, shallowRef, type Ref } from 'vue';

/** Height an element takes at the moment, `0` while it is empty. */
export function useHeight(element: Readonly<Ref<HTMLElement | null>>): Readonly<Ref<number>> {
  const height = shallowRef(0);
  const observer = new ResizeObserver(() => {
    height.value = element.value?.offsetHeight ?? 0;
  });
  onMounted(() => {
    if (element.value !== null) observer.observe(element.value);
  });
  onBeforeUnmount(() => {
    observer.disconnect();
  });
  return height;
}
