import type { ObjectTemplate } from '@zukumi/engine';
import {
  placeGap,
  placesInRows,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
  type Point,
  type Rect,
} from '@zukumi/model';
import type { Frame } from '../frames/frame-order';
import { creationAt, creationOf } from '../insert/object-creation';
import { moveWithContent } from './move';

export interface BoardPlaces {
  readonly view: DocumentView;
  boundsOf: (id: Id) => Rect | null;
  /** Whether nobody or only somebody else may change the object. */
  isFixed: (object: BoardObject) => boolean;
  /** Whether others must not be able to tell from the places that the object is there. */
  isUnseen: (id: Id) => boolean;
}

/** Moves objects to a free place in a frame. A frame without enough room grows. */
export function moveInto(
  frame: Frame,
  objects: readonly BoardObject[],
  area: Rect,
  places: BoardPlaces,
): Operation[] {
  const { view, boundsOf, isFixed } = places;
  const moved = new Set(objects.map(({ id }) => id));
  const { width, height } = area;
  const taken = takenIn(frame.id, moved, places);
  const [place] = placesInRows(areaOf(frame), { width, height }, 1, taken);
  if (place === undefined) return [];
  const { grown, operations } = growFor(frame, { ...area, ...place }, isFixed(frame));
  return [
    ...operations,
    ...moveWithContent(
      objects,
      { x: place.x - area.x, y: place.y - area.y },
      withObject(view, grown),
      (id) => boundsOf(id)?.height,
    ),
  ];
}

/** A new object on a free place in a frame. */
export function creationIn(
  frame: Frame,
  template: ObjectTemplate,
  object: Id,
  places: BoardPlaces,
): Operation[] {
  const { view, isFixed } = places;
  const area = areaOf(frame);
  const taken = takenIn(frame.id, new Set(), places);
  let growth: Growth = { grown: frame, operations: [] };
  let corner: Point = area;
  const placeFor = (size: Pick<Rect, 'width' | 'height'>): Point => {
    [corner = area] = placesInRows(area, size, 1, taken);
    growth = growFor(frame, { ...size, ...corner }, isFixed(frame));
    return corner;
  };
  creationOf(template, object, placeFor, { view });
  // Only within the grown frame is it clear that the frame holds the object.
  const creation = creationAt(template, object, corner, {
    view: withObject(view, growth.grown),
  });
  return [...growth.operations, creation];
}

interface Growth {
  readonly grown: Frame;
  readonly operations: readonly Operation[];
}

/** A fixed frame stays as it is, so what has no room lies below it. */
function growFor(frame: Frame, rect: Rect, isFrameFixed: boolean): Growth {
  const { x, y, width, height } = frame.props;
  const wanted = {
    width: Math.max(width, Math.ceil(rect.x + rect.width + placeGap - x)),
    height: Math.max(height, Math.ceil(rect.y + rect.height + placeGap - y)),
  };
  if (isFrameFixed || (wanted.width === width && wanted.height === height)) {
    return { grown: frame, operations: [] };
  }
  return {
    grown: { ...frame, props: { ...frame.props, ...wanted } },
    operations: [{ op: 'set', object: frame.id, props: wanted }],
  };
}

function areaOf({ props: { x, y, width, height } }: Frame): Rect {
  return { x, y, width, height };
}

function takenIn(
  frame: Id,
  without: ReadonlySet<Id>,
  { view, boundsOf, isUnseen }: BoardPlaces,
): Rect[] {
  return [...view.ids()].flatMap((id) => {
    const isInside = !without.has(id) && !isUnseen(id) && view.get(id)?.props.parent === frame;
    return isInside ? (boundsOf(id) ?? []) : [];
  });
}

function withObject(view: DocumentView, object: BoardObject): DocumentView {
  return {
    size: view.size,
    ids: () => view.ids(),
    get: (id) => (id === object.id ? object : view.get(id)),
  };
}
