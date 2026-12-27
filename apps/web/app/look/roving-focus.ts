import { onBeforeUnmount, onMounted, onUpdated, type Ref } from 'vue';
import { bringIntoSight } from './bring-into-sight';

const stops = 'button:not(:disabled), a[href], [role="combobox"]';

/**
 * Makes a toolbar one stop in the tab order. The arrow keys move inside it, Home and End lead to its
 * ends. Works with whatever controls the toolbar shows at the moment. In a grid with several columns
 * up and down lead to the neighbouring row. `start` selects where to begin instead of the first one.
 */
export function useRovingFocus(
  root: Readonly<Ref<HTMLElement | null>>,
  columns = 1,
  start?: string,
): {
  onKeydown: (event: KeyboardEvent) => void;
  onFocusin: (event: FocusEvent) => void;
} {
  const controls = () => [...(root.value?.querySelectorAll<HTMLElement>(stops) ?? [])];
  // A narrow page leaves out some controls, which then cannot take the focus.
  const items = () => controls().filter((control) => control.checkVisibility());

  let stop: Element | undefined;

  function makeStop(chosen: Element | undefined): void {
    stop = chosen;
    for (const control of controls()) control.tabIndex = control === chosen ? 0 : -1;
  }

  function refresh(): void {
    const all = items();
    const known = [document.activeElement, stop];
    makeStop(
      known.map((candidate) => all.find((item) => item === candidate)).find(Boolean) ??
        (start === undefined ? undefined : all.find((item) => item.matches(start))) ??
        all[0],
    );
  }

  const observer = new ResizeObserver(refresh);
  onMounted(() => {
    refresh();
    if (root.value !== null) observer.observe(root.value);
  });
  onUpdated(refresh);
  onBeforeUnmount(() => {
    observer.disconnect();
  });

  return {
    onFocusin: ({ target }) => {
      const item = items().find((candidate) => candidate === target);
      if (item === undefined) return;
      makeStop(item);
      bringIntoSight(item);
    },
    onKeydown: (event) => {
      const all = items();
      const index = all.findIndex((item) => item === event.target);
      if (index < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const next = nextIndex(event.key, index, all.length, columns);
      if (next === null) return;
      event.preventDefault();
      all[next]?.focus();
    },
  };
}

export function nextIndex(key: string, index: number, count: number, columns = 1): number | null {
  switch (key) {
    case 'ArrowRight':
      return (index + 1) % count;
    case 'ArrowLeft':
      return (index - 1 + count) % count;
    case 'ArrowDown':
      return index + columns < count ? index + columns : index % columns;
    case 'ArrowUp':
      return index >= columns
        ? index - columns
        : index + columns * Math.floor((count - 1 - index) / columns);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
