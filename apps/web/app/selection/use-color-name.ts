import type { FreeColor } from '@zukumi/model';
import type { NamedColor } from './colors';
import { colorWord } from './color-word';

/** What a colour is called, for a free one its code. */
export function useColorName(): (color: NamedColor | FreeColor | undefined) => string {
  const text = useText();
  return (color) => (color === undefined ? text('connector.mixed') : colorWord(color, text));
}
