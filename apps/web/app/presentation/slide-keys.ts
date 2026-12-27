import { focusKind } from '../keyboard/areas';

export type SlideKey = 'next' | 'previous' | 'end';

const keys: Readonly<Record<string, SlideKey>> = {
  ArrowRight: 'next',
  PageDown: 'next',
  ' ': 'next',
  ArrowLeft: 'previous',
  PageUp: 'previous',
  Escape: 'end',
};

/** Controls that need the arrows themselves. */
const withArrows =
  '[role="toolbar"], [role="radiogroup"], [role="tablist"], [role="slider"], [role="separator"]';

/** What the key does for this person. Leaving the full screen never ends the presentation of all. */
export function slideActionOf(
  key: SlideKey,
  { isFull, isPresenting }: { readonly isFull: boolean; readonly isPresenting: boolean },
): SlideKey | 'leave_full_screen' | null {
  if (key === 'end' && isFull) return 'leave_full_screen';
  return isPresenting ? key : null;
}

/** The space bar presses the button in focus, and a panel closes on escape. */
function isTaken({ key, target }: KeyboardEvent): boolean {
  if (key === ' ') return true;
  const owner = key === 'Escape' ? '[data-area="panel"]' : withArrows;
  return target instanceof Element && target.closest(owner) !== null;
}

/** What a key means for whoever presents, `null` if it belongs to something else. */
export function slideKeyOf(event: KeyboardEvent, canvas: HTMLElement): SlideKey | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  const key = keys[event.key] ?? null;
  switch (focusKind(event.target, canvas)) {
    case 'canvas':
      return key;
    case 'control':
      return isTaken(event) ? null : key;
    case 'dialog':
    case 'field':
      return null;
  }
}
