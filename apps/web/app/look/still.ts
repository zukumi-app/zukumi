import type { ObjectDirective } from 'vue';

const still = new WeakSet<EventTarget>();

function mark(element: HTMLElement, isStill: boolean): void {
  if (isStill) still.add(element);
  else still.delete(element);
}

function swallow(event: Event): void {
  if (event.currentTarget === null || !still.has(event.currentTarget)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}

/**
 * For a button that may have no effect right now. The browser would take the focus from a disabled
 * one. This one keeps it and can still be found, but neither acts nor takes the focus by a click.
 */
export const vStill: ObjectDirective<HTMLElement, boolean> = {
  created: (element, { value }) => {
    mark(element, value);
    // Goes ahead of whatever else listens to the button.
    for (const type of ['mousedown', 'click']) element.addEventListener(type, swallow, true);
  },
  beforeUpdate: (element, { value }) => {
    mark(element, value);
  },
};
