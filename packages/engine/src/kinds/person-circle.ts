import { lineHeightOf } from '../text/index.ts';
import type { BoardObject } from '@zukumi/model';
import {
  initialsSize,
  isNumber,
  NUMBER_SIZE,
  numberPlace,
  slotsOf,
  type CirclePlace,
} from './circle-size.ts';
import type { ColorName, DrawItem, LaidOutText } from './draw-item.ts';
import type { DrawContext, Figure } from './kind-view.ts';
import { oneLine } from './one-line.ts';
import { ellipsePath } from './paths.ts';

/** The ring and the gap within it. */
const RIM = 1.5;

/**
 * A person as a circle: their picture or their initials, in a ring of their colour as long as they are
 * here. Without anything known it is the same for everybody.
 */
export function circleItems(
  figure: Figure | null,
  { x, y, size, ring }: CirclePlace,
  initials: LaidOutText | null,
  scale = 1,
): DrawItem[] {
  const disc = (inset: number, fill: ColorName | null, edge: ColorName | null): DrawItem => {
    const side = (size - 2 * inset) * scale;
    const corner = { x: (x + inset) * scale, y: (y + inset) * scale };
    const stroke = edge === null ? null : { color: edge, width: scale, style: 'solid' as const };
    return {
      type: 'path',
      path: ellipsePath({ ...corner, width: side, height: side }),
      fill,
      stroke,
    };
  };
  const color = figure?.isHere === true ? figure.color : null;
  const rim = ring * RIM;
  const portrait = figure?.picture ?? null;
  return [
    // An edge takes the place of the fill below it, even an invisible one, so it lies behind.
    ...(color === null
      ? [disc(rim, null, 'ink-soft')]
      : [
          disc(0, null, 'person-edge'),
          disc(0, `person-${color}`, null),
          disc(ring, 'raised', null),
        ]),
    disc(rim, 'note-sand', null),
    ...(initials === null
      ? []
      : centeredItems(initials, { x, y, size }, scale, {
          fontSize: initialsSize(size),
          color: 'note-ink',
        })),
    // The initials stay below it, so they are there until it has arrived.
    ...(portrait === null
      ? []
      : [
          {
            type: 'portrait',
            portrait,
            x: (x + rim) * scale,
            y: (y + rim) * scale,
            size: (size - 2 * rim) * scale,
          } as const,
        ]),
  ];
}

/**
 * Everybody in charge of an object. Nothing stands where nobody is to be named. The number has no
 * circle around it, which would stay behind empty where the number is too small to read.
 */
export function slotItems(
  object: BoardObject,
  places: readonly CirclePlace[],
  { text, figureOf }: Pick<DrawContext, 'text' | 'figureOf'>,
  { scale = 1, numberColor = 'note-ink' }: { scale?: number; numberColor?: ColorName } = {},
): DrawItem[] {
  return slotsOf(object).flatMap((slot, index) => {
    const [words, place] = [text(slot.field), places[index]];
    if (words === null || place === undefined) return [];
    if (isNumber(slot)) {
      return centeredItems(words, numberPlace(place), scale, {
        fontSize: NUMBER_SIZE,
        color: numberColor,
      });
    }
    const [person] = slot.people;
    const figure = person === undefined ? null : (figureOf?.(person) ?? null);
    return circleItems(figure, place, words, scale);
  });
}

function centeredItems(
  words: LaidOutText,
  { x, y, size }: Omit<CirclePlace, 'ring'>,
  scale: number,
  { fontSize, color }: { fontSize: number; color: ColorName },
): DrawItem[] {
  const { parts, width } = oneLine(words, fontSize);
  return parts.map(({ text, start }) => ({
    type: 'text',
    text,
    color,
    x: (x + (size - width) / 2 + start) * scale,
    y: (y + (size - lineHeightOf(fontSize)) / 2) * scale,
    scale,
    isExtra: true,
  }));
}
