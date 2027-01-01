const order = [
  'canvas',
  'strip',
  'presentation',
  'selection',
  'toolbar',
  'zoom',
  'panel',
  'notice',
  'header',
] as const;

interface Searchable {
  querySelectorAll: (selector: string) => Iterable<unknown>;
}

const htmlElementsIn = (found: Iterable<unknown>): HTMLElement[] =>
  [...found].filter((each) => each instanceof HTMLElement);

/** The first control of an area that takes the focus. */
function firstStop(area: Searchable): HTMLElement | undefined {
  const controls = area.querySelectorAll(
    'button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]',
  );
  return htmlElementsIn(controls).find(
    (control) =>
      control.tabIndex >= 0 &&
      control.checkVisibility({ visibilityProperty: true }) &&
      control.closest('[inert]') === null,
  );
}

/**
 * Areas of the page that are shown at the moment, in the order of F6. An area without anything
 * that takes the focus is left out, as the way would end there.
 */
export function shownAreas(root: Searchable): HTMLElement[] {
  return order
    .flatMap((name) => htmlElementsIn(root.querySelectorAll(`[data-area="${name}"]`)))
    .filter((area) => firstStop(area) !== undefined);
}

/**
 * The area after the one with the focus. `null` after the last, so that the browser takes the key
 * and its own controls stay within reach.
 */
export function nextArea<Focused, Area extends { contains: (other: Focused) => boolean }>(
  areas: readonly Area[],
  focused: Focused,
): Area | null {
  const index = areas.findIndex((area) => area.contains(focused));
  return areas[index + 1] ?? null;
}

/** Puts the focus on the first control of an area that takes it. */
export function focusArea(area: Searchable): void {
  firstStop(area)?.focus();
}

export const dialogs = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
/** These close with Escape or a click beside them, unlike panels one works next to. */
const openLayer = `[data-dismissable-layer]:is(${dialogs})`;

/** An element of which only matters what lies in it. */
export interface Holder {
  contains: (other: Node) => boolean;
}

/** Whether the focus is in a field of the page without any text, where the caret cannot move. */
export function isEmptyField(target: unknown, page: Holder): boolean {
  if (!(target instanceof Element)) return false;
  const field = target.closest('[contenteditable="true"]');
  if (field === null || !page.contains(field)) return false;
  return field.childElementCount === 1 && field.textContent === '';
}

export function focusKind(
  target: unknown,
  canvas: Holder,
): 'canvas' | 'field' | 'control' | 'dialog' {
  if (!(target instanceof Element) || target === document.body) {
    // A button that made way for something else has lost the focus, but its menu is still open.
    return document.querySelector(openLayer) === null ? 'canvas' : 'dialog';
  }
  if (target.closest(dialogs) !== null) return 'dialog';
  // A field that waits for the first character looks and works like the selected object.
  if (target.closest('[data-waiting]') !== null) return 'canvas';
  if (target.closest('input, textarea, select, [contenteditable="true"]') !== null) return 'field';
  // Pins lie on the canvas and are buttons.
  const isOnCanvas = canvas.contains(target) && target.closest('button') === null;
  return isOnCanvas ? 'canvas' : 'control';
}

/** Whether copying and pasting mean the board, also right after a click on one of its buttons. */
export function takesClipboard(type: string, canvas: Holder): boolean {
  const kind = focusKind(document.activeElement, canvas);
  if (kind !== 'control') return kind === 'canvas';
  // Text that is marked in a panel is what the person wants to copy.
  return type === 'paste' || document.getSelection()?.isCollapsed !== false;
}
