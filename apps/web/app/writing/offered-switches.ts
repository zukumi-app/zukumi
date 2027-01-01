import type { BarOption } from '../settings/option-levels';
import { switches } from '../selection/text-style';
import type { Switch } from './text-commands';

/** Bold and italic are there for everybody, the lines under and through a text only from their level on. */
export function offeredSwitches(
  offered: (option: BarOption, isInUse: boolean) => boolean,
  inUse: readonly Switch[],
): Switch[] {
  const lines: ReadonlySet<Switch> = new Set(['underline', 'strike']);
  return switches.filter((name) => !lines.has(name) || offered('textLines', inUse.includes(name)));
}
