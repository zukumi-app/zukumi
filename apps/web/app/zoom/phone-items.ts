import type { DropdownMenuItem } from '@nuxt/ui';
import { partItems, type OpenParts, type ViewAction } from './view-actions';

interface PhoneView extends OpenParts {
  readonly percent: string;
}

/** Three choices share the first line. */
const third = 'inline-flex w-1/3 min-h-12 items-center justify-center align-top';
/** The sign or the number says it for the eye, the label for a screen reader. */
const signOnly = { itemWrapper: 'sr-only', itemTrailing: 'hidden' };
export const phoneRow = 'min-h-12 items-center pointer-coarse:min-h-12';

/** The first choices in the menu of a phone, which has no other button for the view. */
export function phoneItems(view: PhoneView): DropdownMenuItem[][] {
  return [zoomLine(view), placeLines(view)];
}

/** Zooming takes several steps, so the menu stays open. */
function zoomLine({ text, percent, act }: PhoneView): DropdownMenuItem[] {
  const staying = (action: ViewAction) => (event: Event) => {
    event.preventDefault();
    act(action);
  };
  return [
    {
      label: text('zoom.out'),
      icon: 'minus',
      class: third,
      ui: signOnly,
      onSelect: staying('zoom_out'),
    },
    {
      slot: 'percent',
      label: text('zoom.toHundred', { percent }),
      class: third,
      ui: { itemWrapper: 'flex-none', itemTrailing: 'hidden' },
      onSelect: staying('zoom_reset'),
    },
    {
      label: text('zoom.in'),
      icon: 'add',
      class: third,
      ui: signOnly,
      onSelect: staying('zoom_in'),
    },
  ];
}

function placeLines(view: PhoneView): DropdownMenuItem[] {
  return [
    {
      label: view.text('zoom.all'),
      onSelect: () => {
        view.act('show_all');
      },
    },
    ...partItems(view),
  ].map((item) => ({ ...item, class: phoneRow }));
}
