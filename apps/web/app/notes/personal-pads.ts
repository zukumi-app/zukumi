import {
  kinds,
  objectSize,
  orderRun,
  type DocumentView,
  type Id,
  type Operation,
  type Point,
} from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { highestOrder } from '../connection/adoption';
import type { Pad } from './pads';

const gap = 60;

/** Width and height of a row with one pad for each person. */
export function rowSize(pad: Pad, count: number): { width: number; height: number } {
  const { width, height } = padSize(pad);
  return { width: count * (width + gap) - gap, height };
}

interface PadRow {
  readonly corner: Point;
  readonly view: DocumentView;
  readonly newId: () => Id;
}

/** One equal pad for each person, side by side. */
export function personalPads(
  pad: Pad,
  people: readonly Pick<PersonRef, 'id'>[],
  { corner, view, newId }: PadRow,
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
