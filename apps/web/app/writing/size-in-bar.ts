import { mostNoteFontSize, shareForSize, sizeWithShare } from '@zukumi/model';
import { mostTextSize, type LargestListed } from '../selection/text-sizes';
import type { CellSize } from './cell-look';
import type { ObjectSize } from './object-size';
import type { TextLook } from './text-commands';
import type { BarCommand, ShownFormat } from './writing-contract';

/** What the bar shows and changes as the size: that of the marked characters, or of all of them. */
export interface SizeInBar {
  /** `undefined` for several. */
  readonly shown: number | undefined;
  /** `null` for characters or cells that follow something else, `undefined` for several. */
  readonly own: number | null | undefined;
  /** Whether there is something they can follow. */
  readonly canFollow: boolean;
  /** The largest that has any effect. */
  readonly most: number;
  /** Where the list of sizes ends. */
  readonly largest: LargestListed;
  /** `null` follows again. */
  readonly commandFor: (fontSize: number | null) => BarCommand;
}

/** `null` for words whose size nobody can choose. */
export function sizeInBar({ size, look, textSize, marked, tools }: ShownFormat): SizeInBar | null {
  if (tools.includes('size') && (marked !== null || size === null))
    return ofCharacters(look, textSize);
  return size === null ? null : ofAll(size, look, textSize);
}

/** Single characters can still have a size of their own, which a size for all of them takes away. */
function ofAll(
  size: CellSize | ObjectSize,
  { share }: Pick<TextLook, 'share'>,
  textSize: number,
): SizeInBar {
  const { own, base } = wholeOf(size, textSize);
  const isFitted = 'limit' in size;
  const shown = share === undefined ? undefined : Math.round(sizeWithShare(base, share));
  return {
    shown,
    own: share === null ? own : shown,
    canFollow: !('whole' in size),
    most: isFitted ? mostNoteFontSize : mostTextSize,
    largest: isFitted ? 72 : 96,
    commandFor: (fontSize) => ({ type: 'size', fontSize }),
  };
}

function wholeOf(
  size: CellSize | ObjectSize,
  textSize: number,
): { readonly own: number | null; readonly base: number } {
  if ('table' in size) return { own: size.own, base: size.own ?? size.table };
  if ('whole' in size) return { own: size.whole, base: size.whole };
  // What there is room for can be less than somebody has chosen.
  return { own: size.limit === null ? null : textSize, base: textSize };
}

function ofCharacters({ share }: Pick<TextLook, 'share'>, textSize: number): SizeInBar {
  const shown = share === undefined ? undefined : Math.round(sizeWithShare(textSize, share));
  return {
    shown,
    own: share === null ? null : shown,
    canFollow: true,
    most: mostTextSize,
    largest: 72,
    commandFor: (fontSize) => ({
      type: 'share',
      share: fontSize === null || fontSize === textSize ? null : shareForSize(fontSize, textSize),
    }),
  };
}
