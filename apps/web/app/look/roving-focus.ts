import { onBeforeUnmount, onMounted, onUpdated, watch, type Ref } from 'vue';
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
  const controls = (): HTMLElement[] => controlsIn(root.value);
  // A narrow page leaves out some controls, which then cannot take the focus.
  const items = (): HTMLElement[] => controls().filter((control) => control.checkVisibility());

  let stop: Element | undefined;

  /** Where to begin, if possible at a control that has an effect. */
  function firstIn(all: readonly HTMLElement[]): HTMLElement | undefined {
    return (
      all.find((item) => start !== undefined && item.matches(start)) ??
      all.find((item) => item.ariaDisabled !== 'true') ??
      all[0]
    );
  }

  function makeStop(chosen: Element | undefined): void {
    stop = chosen;
    for (const control of controls()) control.tabIndex = control === chosen ? 0 : -1;
  }

  function refresh(): void {
    const all = items();
    const known = firstOf([document.activeElement, stop], all);
    makeStop(known ?? firstIn(all));
  }

  useRefresh(root, refresh);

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
      const next = nextIndex(keyAlong(event.key, root.value), index, all.length, columns);
      if (next === null) return;
      event.preventDefault();
      all[next]?.focus();
    },
  };
}

/** Looks again whenever the toolbar may show other controls. */
function useRefresh(root: Readonly<Ref<HTMLElement | null>>, refresh: () => void): void {
  const observer = new ResizeObserver(refresh);
  // A control can come later, or have an effect only now, without any change of the toolbar itself.
  const controls = new MutationObserver(refresh);
  // Whoever uses it may want to focus the stop as soon as it is mounted.
  onMounted(refresh);
  // In a dialog, the toolbar appears after the component that uses it.
  watch(
    root,
    (shown) => {
      refresh();
      controls.disconnect();
      if (shown === null) return;
      observer.observe(shown);
      controls.observe(shown, { childList: true, subtree: true, attributeFilter: ['disabled'] });
    },
    { flush: 'post' },
  );
  onUpdated(refresh);
  onBeforeUnmount(() => {
    observer.disconnect();
    controls.disconnect();
  });
}

function controlsIn(root: HTMLElement | null): HTMLElement[] {
  return [...(root?.querySelectorAll<HTMLElement>(stops) ?? [])];
}

/** The first of the elements that is among the items. */
function firstOf(
  elements: readonly (Element | null | undefined)[],
  items: readonly HTMLElement[],
): HTMLElement | undefined {
  return elements
    .map((element) => items.find((item) => item === element))
    .find((item) => item !== undefined);
}

/** The arrow that leads to the same neighbour from left to right, as controls may run the other way. */
export function keyAlong(key: string, area: Element | null): string {
  if (area === null || getComputedStyle(area).direction === 'ltr') return key;
  if (key === 'ArrowLeft') return 'ArrowRight';
  return key === 'ArrowRight' ? 'ArrowLeft' : key;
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
