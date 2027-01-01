/** Begins with the first button that is shown. Nothing happens in a bar that is hidden as a whole. */
export function focusFirst(root: Pick<HTMLElement, 'querySelectorAll'> | null): void {
  const buttons = [...(root?.querySelectorAll('button') ?? [])];
  buttons.find((button) => !button.disabled && button.checkVisibility())?.focus();
}
