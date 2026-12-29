import type { DropdownMenuItem } from '@nuxt/ui';
import type { TextKey } from '~/composables/useText';

export type ViewAction =
  'zoom_in' | 'zoom_out' | 'zoom_reset' | 'show_all' | 'show_selection' | 'map' | 'frames';

interface PhoneView {
  readonly text: (key: TextKey, values?: Record<string, string>) => string;
  readonly percent: string;
  readonly hasMap: boolean;
  readonly hasFrameList: boolean;
  readonly act: (action: ViewAction) => void;
}

/** Three choices share the first line. */
const third = 'inline-flex w-1/3 min-h-12 items-center justify-center align-top';
/** The sign or the number says it for the eye, the label for a screen reader. */
const signOnly = { itemWrapper: 'sr-only', itemTrailing: 'hidden' };
export const phoneRow = 'min-h-12 items-center pointer-coarse:min-h-12';

/** What a wide page shows as buttons, as the first choices in the menu of a phone. */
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

function placeLines({ text, hasMap, hasFrameList, act }: PhoneView): DropdownMenuItem[] {
  return [
    {
      label: text('zoom.all'),
      class: phoneRow,
      onSelect: () => {
        act('show_all');
      },
    },
    {
      type: 'checkbox',
      label: text('zoom.map'),
      class: phoneRow,
      checked: hasMap,
      onUpdateChecked: () => {
        act('map');
      },
    },
    {
      type: 'checkbox',
      label: text('frames.label'),
      class: phoneRow,
      checked: hasFrameList,
      onUpdateChecked: () => {
        act('frames');
      },
    },
  ];
}
