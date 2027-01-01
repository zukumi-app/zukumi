import { isFreeColor, type FreeColor } from '@zukumi/model';

function isNamed<Named extends string>(color: Named | FreeColor): color is Named {
  return !isFreeColor(color);
}

/** What a colour is called, for a free one its code. */
export function colorWord<Named extends string>(
  color: Named | FreeColor,
  text: (key: `color.${NoInfer<Named>}`) => string,
): string {
  return isNamed(color) ? text(`color.${color}`) : color;
}
