import type { ObjectDirective } from 'vue';
import type { KeyCap } from './key-cap';
import type { TooltipSide } from './tooltip-side';

export interface Tip {
  readonly text: string;
  readonly keys?: readonly KeyCap[];
  readonly side?: TooltipSide | undefined;
}

const tips = new WeakMap<Element, Tip>();

function remember(element: Element, tip: Tip | null): void {
  if (tip === null) tips.delete(element);
  else tips.set(element, tip);
}

/** Gives an element a tooltip. One layer shows them all, so a button brings nothing else along. */
export const vTip: ObjectDirective<Element, Tip | null> = {
  mounted: (element, { value }) => {
    remember(element, value);
  },
  updated: (element, { value }) => {
    remember(element, value);
  },
};

/** The element with a tooltip in or around which something happened. */
export function tipAt(target: EventTarget | null): { element: Element; tip: Tip } | null {
  let element = target instanceof Element ? target : null;
  while (element !== null) {
    const tip = tips.get(element);
    if (tip !== undefined) return { element, tip };
    element = element.parentElement;
  }
  return null;
}
