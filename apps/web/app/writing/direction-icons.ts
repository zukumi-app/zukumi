import type { TextDirection } from '@zukumi/model';

const icons = {
  automatic: 'M4 5.5h12M4 5.5l2-2M4 5.5l2 2M16 14.5H4M16 14.5l-2-2M16 14.5l-2 2',
  ltr: 'M4 4.5h12M4 8.5h7M4 14.5h12M16 14.5l-2.4-2.2M16 14.5l-2.4 2.2',
  rtl: 'M4 4.5h12M9 8.5h7M4 14.5h12M4 14.5l2.4-2.2M4 14.5l2.4 2.2',
} as const;

/** `null` leaves it to the first letter of each line. */
export const directions = [
  { name: 'automatic', direction: null, icon: icons.automatic },
  { name: 'ltr', direction: 'ltr', icon: icons.ltr },
  { name: 'rtl', direction: 'rtl', icon: icons.rtl },
] as const satisfies readonly { direction: TextDirection | null; [detail: string]: unknown }[];

/** Lines with different directions show the icon of the automatic one. */
export function directionIcon(direction: TextDirection | null | undefined): string {
  return icons[direction ?? 'automatic'];
}
