import type { DropdownMenuItem } from '@nuxt/ui';
import type { TextKey } from '~/composables/useText';
import type { KeyCap } from '~/look/key-cap';

export type ViewAction =
  'zoom_in' | 'zoom_out' | 'zoom_reset' | 'show_all' | 'show_selection' | 'map' | 'frames';

export interface OpenParts {
  readonly text: (key: TextKey, values?: Record<string, string>) => string;
  /** The shortcut of the map, for pages that show shortcuts. */
  readonly mapKeys?: KeyCap[];
  readonly hasMap: boolean;
  readonly hasFrameList: boolean;
  readonly act: (action: ViewAction) => void;
}

/** Opens and closes what helps to find the way on a large board. */
export function partItems({
  text,
  mapKeys = [],
  hasMap,
  hasFrameList,
  act,
}: OpenParts): DropdownMenuItem[] {
  return [
    {
      type: 'checkbox',
      label: text('zoom.map'),
      kbds: mapKeys,
      checked: hasMap,
      onUpdateChecked: () => {
        act('map');
      },
    },
    {
      type: 'checkbox',
      label: text('frames.label'),
      checked: hasFrameList,
      onUpdateChecked: () => {
        act('frames');
      },
    },
  ];
}
