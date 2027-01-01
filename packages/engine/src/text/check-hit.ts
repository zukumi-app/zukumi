import type { Point } from '@zukumi/model';
import type { TextLayout } from './layout.ts';

export interface CheckHit {
  readonly paragraph: number;
  /** As it is now, before anybody ticks it. */
  readonly checked: boolean;
}

/** The box to tick at a point, counted from the corner of the text box before its scale. */
export function checkAt(
  { lines, offsetTop }: TextLayout,
  boxWidth: number,
  { x, y }: Point,
): CheckHit | null {
  const down = y - offsetTop;
  const line = lines.find(({ top, height }) => down >= top && down < top + height);
  if (line?.marker?.type !== 'check') return null;
  const { marker, direction, inset, paragraph } = line;
  const distance = direction === 'rtl' ? boxWidth - x : x;
  // Up to the first letter everything counts, because a box alone is hard to hit with a finger.
  const reach = inset - marker.x - marker.width;
  const isHit = distance >= marker.x - reach && distance < inset;
  return isHit ? { paragraph, checked: marker.checked } : null;
}
