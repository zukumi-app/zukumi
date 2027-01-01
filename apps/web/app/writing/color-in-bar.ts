import type { AnyInk } from '@zukumi/model';
import type { BarCommand, ShownFormat } from './writing-contract';

/** What the bar shows and changes as the colour: that of the marked characters, or of all of them. */
export interface ColorInBar {
  /** `undefined` for several. */
  readonly shown: AnyInk | undefined;
  readonly commandFor: (color: AnyInk) => BarCommand;
}

export function colorInBar({
  look,
  ink,
  marked,
}: Pick<ShownFormat, 'look' | 'ink' | 'marked'>): ColorInBar {
  const usual = ink ?? 'ink';
  return {
    shown: look.color === null ? usual : look.color,
    commandFor: (color) =>
      ink !== null && marked === null
        ? { type: 'ink', color }
        : { type: 'color', color: color === usual ? null : color },
  };
}
