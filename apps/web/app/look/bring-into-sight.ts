/**
 * Shows a control as a whole once the keyboard leads to it, because browsers are content with a part.
 * With the pointer it stays where it is, so that it does not move away below the click.
 */
export function bringIntoSight(control: {
  matches: (selector: string) => boolean;
  scrollIntoView: (options: ScrollIntoViewOptions) => void;
}): void {
  if (!control.matches(':focus-visible')) return;
  control.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
