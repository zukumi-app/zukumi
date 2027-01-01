import type { TextDirection } from '@zukumi/model';
import { graphemes, hasEmoji, hasRightToLeft } from './characters.ts';
import type { TextMeasure } from './measure.ts';

type Scales = Pick<TextMeasure, 'fontScale' | 'letterScale'>;

/** Characters side by side that have the same direction and scale. */
export interface ScaledPiece {
  readonly text: string;
  readonly direction: TextDirection;
  /** At which multiple of its size the canvas gives the piece the width it has in the document. */
  readonly scale: number;
}

/** Digits have an order of their own, and invisible signs can change any other. */
const SPECIAL_ORDER = /[\p{N}\p{Bidi_Control}]/u;
/** Letters, and the pictures made of letters, such as flags. */
const LEFT_TO_RIGHT = /[\p{L}\u{1F100}-\u{1F2FF}\u{3297}\u{3299}]/u;

/**
 * Divides a run where the scale changes, from the side where it starts reading. What runs against
 * it stands in reverse order. A run whose order only the browser knows stays whole.
 */
export function scaledPieces(
  text: string,
  direction: TextDirection,
  { fontScale, letterScale }: Scales,
): ScaledPiece[] {
  const withEmoji = hasEmoji(text);
  if (!withEmoji || fontScale === letterScale || SPECIAL_ORDER.test(text)) {
    return [{ text, direction, scale: withEmoji ? fontScale : letterScale }];
  }
  const characters = graphemes(text);
  const directions = directionsOf(characters, direction);
  const pieces: ScaledPiece[] = [];
  characters.forEach((character, index) => {
    const scale = hasEmoji(character) ? fontScale : letterScale;
    const own = directions[index] ?? direction;
    const last = pieces.at(-1);
    if (last?.scale === scale && last.direction === own) {
      pieces[pieces.length - 1] = { ...last, text: last.text + character };
    } else {
      pieces.push({ text: character, direction: own, scale });
    }
  });
  return inVisualOrder(pieces, direction);
}

/** Signs and spaces go with the letters around them, or with the whole run if those differ. */
function directionsOf(characters: readonly string[], whole: TextDirection): TextDirection[] {
  const directions: TextDirection[] = [];
  let before = whole;
  const fillUpTo = (index: number, after: TextDirection): void => {
    const between = before === after ? after : whole;
    while (directions.length < index) directions.push(between);
  };
  characters.forEach((character, index) => {
    const own = letterDirection(character);
    if (own === null) return;
    fillUpTo(index, own);
    directions.push(own);
    before = own;
  });
  fillUpTo(characters.length, whole);
  return directions;
}

function letterDirection(character: string): TextDirection | null {
  if (hasRightToLeft(character)) return 'rtl';
  return LEFT_TO_RIGHT.test(character) ? 'ltr' : null;
}

function inVisualOrder(pieces: readonly ScaledPiece[], whole: TextDirection): ScaledPiece[] {
  const ordered: ScaledPiece[] = [];
  let against: ScaledPiece[] = [];
  for (const piece of pieces) {
    if (piece.direction !== whole) {
      against = [piece, ...against];
      continue;
    }
    ordered.push(...against, piece);
    against = [];
  }
  return [...ordered, ...against];
}
