import { assigneesOf, type BoardObject, type Id, type Rect } from '@zukumi/model';
import { fixedSize } from '../text/index.ts';
import type { CaptionTools, TextPlace } from './kind-view.ts';

/** The square around the circle of a person, with the width of its ring. */
export interface CirclePlace {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly ring: number;
}

/** As it stands on notes, cards and shapes. */
export const smallCircle = { size: 24, ring: 2 } as const;

/** How large the initials are in a circle of this size. Small circles need larger ones to be read. */
export const initialsSize = (size: number): number => Math.round(4 + size * 0.27);

/** More circles than this never stand on an object. The last one may give a number instead. */
const MOST_CIRCLES = 3;
/** How much of a circle the next one covers: its ring, and hardly anything within. */
const OVERLAP = 4;
/** Of the number, to be read at 100 % as well. Where it cannot be read, nothing stands in its place. */
export const NUMBER_SIZE = 16;

/** One person in charge as a circle, or all those there is no room for as a number. */
export interface Slot {
  /** Of the initials or the number, which nobody writes. */
  readonly field: string;
  readonly people: readonly Id[];
}

/** The circles at the foot of an object, from left to right. */
export function slotsOf(object: BoardObject): readonly Slot[] {
  const people = assigneesOf(object);
  const single = people.length > MOST_CIRCLES ? MOST_CIRCLES - 1 : people.length;
  const groups = [...people.slice(0, single).map((person) => [person]), people.slice(single)];
  return groups
    .filter((group) => group.length > 0)
    .map((group, index) => ({ field: `assignee/${String(index)}`, people: group }));
}

/** What stands in the circles, nothing as long as nobody is to be named. */
export function slotCaptions(
  object: BoardObject,
  tools: CaptionTools,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    slotsOf(object).flatMap(({ field, people }) => {
      const person = people.find((each) => tools.personName(each) !== null);
      if (person === undefined) return [];
      const initials = tools.figureOf?.(person)?.initials ?? '';
      return [[field, people.length > 1 ? `+${String(people.length)}` : initials] as const];
    }),
  );
}

export function squareOf({ x, y, size }: CirclePlace, scale = 1): Rect {
  return { x: x * scale, y: y * scale, width: size * scale, height: size * scale };
}

export function rowWidth(count: number, size: number): number {
  return count === 0 ? 0 : count * (size - OVERLAP) + OVERLAP;
}

/** Places for circles in a row, each a little over the one before, beginning with the given one. */
export function circleRow(first: CirclePlace, count: number): CirclePlace[] {
  const step = first.size - OVERLAP;
  return Array.from({ length: count }, (_, index) => ({ ...first, x: first.x + index * step }));
}

/** Room for what stands in one of the circles. */
export function slotBox(
  object: BoardObject,
  field: string,
  places: readonly CirclePlace[],
  scale = 1,
): TextPlace | null {
  const slots = slotsOf(object);
  const index = slots.findIndex((slot) => slot.field === field);
  const [slot, place] = [slots[index], places[index]];
  if (slot === undefined || place === undefined) return null;
  const box = initialsBox(place, scale);
  return isNumber(slot) ? { ...box, attempts: fixedSize(NUMBER_SIZE) } : box;
}

/** Whether a slot stands for several people. */
export const isNumber = ({ people }: Slot): boolean => people.length > 1;

/** The part of the last place that no circle covers. */
export function numberPlace(place: CirclePlace): CirclePlace {
  return { ...place, x: place.x + OVERLAP, size: place.size - OVERLAP, y: place.y + OVERLAP / 2 };
}

/** Room for the initials of a person. Where they stand follows from their width. */
export function initialsBox({ x, y, size }: Omit<CirclePlace, 'ring'>, scale = 1): TextPlace {
  return {
    ...{ x, y, scale, width: size, height: null, align: 'start', growsTo: null },
    ...{ attempts: fixedSize(initialsSize(size)), color: 'note-ink' },
  };
}
