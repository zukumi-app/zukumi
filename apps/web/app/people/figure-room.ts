import { onBeforeUnmount, onMounted, onUpdated, readonly, shallowRef, type Ref } from 'vue';

/** What the name of the board and the state of saving need, whatever else stands beside them. */
const nameWidth = 164;
const savingWidth = 80;
const widthWithSaving = 768;

/** How many CSS pixels figures may take in a row, so that nothing else has to give way. */
export function useFigureRoom(
  row: Readonly<Ref<HTMLElement | null>>,
  isFixed: (part: Element) => boolean,
): Readonly<Ref<number>> {
  const room = shallowRef(0);

  function measure(): void {
    const element = row.value;
    if (element === null) return;
    const columnGap = Number.parseFloat(getComputedStyle(element).columnGap);
    const gap = Number.isNaN(columnGap) ? 0 : columnGap;
    const parts = [...element.children]
      .filter((part) => isFixed(part))
      .map((part) => part.getBoundingClientRect().width)
      .filter((width) => width > 0);
    const taken = parts.reduce((sum, width) => sum + width + gap, 0);
    const saving = globalThis.innerWidth < widthWithSaving ? 0 : savingWidth;
    // One gap beside the name and one beside the figures.
    room.value = element.clientWidth - taken - nameWidth - saving - gap;
  }

  const observer = new ResizeObserver(measure);
  function observe(): void {
    observer.disconnect();
    if (row.value === null) return;
    observer.observe(row.value);
    for (const part of row.value.children) if (isFixed(part)) observer.observe(part);
    measure();
  }
  onMounted(observe);
  onUpdated(observe);
  onBeforeUnmount(() => {
    observer.disconnect();
  });
  return readonly(room);
}
