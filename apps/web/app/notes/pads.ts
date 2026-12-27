import type { Badge } from '@zukumi/engine';
import {
  countTaken,
  kinds,
  objectSize,
  orderRun,
  takingRefusal,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Operation,
  type PersonRef,
  type Point,
} from '@zukumi/model';
import { highestOrder } from '../connection/adoption';

export type Pad = ObjectOf<'pad'>;

function padsOn(view: DocumentView): Pad[] {
  return [...view.ids()].flatMap((id) => {
    const object = view.get(id);
    return object?.kind === 'pad' ? [object] : [];
  });
}

/**
 * Pads the person can take nothing from. Incognito that includes personal ones, because a note beside
 * them would show who has written it.
 */
export function closedPads(view: DocumentView, own: Id, isIncognito: boolean): ReadonlySet<Id> {
  const objects = [...view.ids()].flatMap((id) => view.get(id) ?? []);
  return new Set(
    padsOn(view)
      .filter(
        (pad) =>
          (isIncognito && pad.props.assignee !== null) ||
          takingRefusal(pad, own, () => countTaken(objects, pad.id, own)) !== null,
      )
      .map(({ id }) => id),
  );
}

/** Tells whom a personal pad belongs to. */
export function padBadges(
  view: DocumentView,
  own: Id,
  nameOf: (person: Id) => string | null,
): Badge[] {
  return padsOn(view).flatMap(({ id, props: { assignee } }) => {
    const name = assignee === null ? null : nameOf(assignee);
    return name === null
      ? []
      : [{ object: id, corner: 'left', text: name, isStrong: assignee === own }];
  });
}

const gap = 60;

/** Width and height of a row with one pad for each person. */
export function rowSize(pad: Pad, count: number): { width: number; height: number } {
  const { width, height } = padSize(pad);
  return { width: count * (width + gap) - gap, height };
}

/** One equal pad for each person, side by side. */
export function personalPads(
  pad: Pad,
  people: readonly Pick<PersonRef, 'id'>[],
  corner: Point,
  view: DocumentView,
  newId: () => Id,
): Operation[] {
  const { format, scale, color, limit } = pad.props;
  const { width } = padSize(pad);
  const orders = orderRun(highestOrder(view), null, people.length);
  return people.map(({ id: assignee }, index) => ({
    op: 'create',
    object: newId(),
    kind: 'pad',
    props: {
      ...kinds.pad.defaults(),
      ...{ format, scale, color, limit, assignee },
      x: Math.round(corner.x) + index * (width + gap),
      y: Math.round(corner.y),
      order: orders[index] ?? '',
    },
  }));
}

function padSize(pad: Pad): { width: number; height: number } {
  const { width, height } = objectSize(pad);
  return { width, height: Number(height) };
}
