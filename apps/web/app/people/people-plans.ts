import {
  kinds,
  orderRun,
  placeGap,
  placesInRows,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Point,
  type Rect,
} from '@zukumi/model';
import { highestOrder } from '../connection/adoption';
import {
  edgesOf,
  frameMargin,
  titleRoom,
  type ArrangementPlan,
  type Size,
} from '../notes/column-plan';
import { creationOfFigure, figureCell, inCell } from './figure-operations';
import { figuresByPerson } from './figures-by-person';

export interface TitledGroup {
  readonly title: string;
  readonly people: readonly Id[];
}

type Frame = ObjectOf<'frame'>;
interface Surroundings {
  readonly view: DocumentView;
  newId: () => Id;
}
type Place = Point & { readonly parent: Id | null };

const mostPerRow = 3;
const step = { x: figureCell.width + placeGap, y: figureCell.height + placeGap };

/** All frames are as large as the largest group needs. */
function frameSizeFor(groups: readonly TitledGroup[]): Size {
  const largest = Math.max(1, ...groups.map(({ people }) => people.length));
  const rows = Math.ceil(largest / mostPerRow);
  return {
    width: Math.min(largest, mostPerRow) * step.x - placeGap + 2 * frameMargin,
    height: rows * step.y - placeGap + 2 * frameMargin,
  };
}

/** Room for all groups side by side, with their titles. */
export function groupsSize(groups: readonly TitledGroup[]): Size {
  const { width, height } = frameSizeFor(groups);
  return {
    width: groups.length * (width + frameMargin) - frameMargin,
    height: titleRoom + height,
  };
}

/** A new frame for every group, with the figures of its people in it. */
export function groupPlan(
  groups: readonly TitledGroup[],
  corner: Point,
  { view, newId }: Surroundings,
): ArrangementPlan {
  const size = frameSizeFor(groups);
  const { lowest, lastPosition } = edgesOf(view);
  const orders = orderRun(null, lowest, groups.length);
  const positions = orderRun(lastPosition, null, groups.length);
  const [left, top] = [Math.round(corner.x), Math.round(corner.y) + titleRoom];
  const framed = groups.map(({ title, people }, index) => {
    const object = newId();
    const place = { x: left + index * (size.width + frameMargin), y: top, ...size };
    const layer = { order: orders[index] ?? '', position: positions[index] ?? '' };
    const props = { ...kinds.frame.defaults(), ...place, ...layer };
    const spots = people.map((_, at) => ({
      ...inCell({
        x: place.x + frameMargin + (at % mostPerRow) * step.x,
        y: place.y + frameMargin + Math.floor(at / mostPerRow) * step.y,
      }),
      parent: object,
    }));
    const operation = { op: 'create', object, kind: 'frame', props } as const;
    return {
      frame: { operation, title },
      places: people.map((id, at) => [id, spots[at]] as const),
    };
  });
  const places = new Map(
    framed.flatMap((each) =>
      each.places.flatMap(([id, spot]): [Id, Place][] => (spot === undefined ? [] : [[id, spot]])),
    ),
  );
  const { frames, moves } = figuresTo(places, { view, newId });
  return { frames: [...framed.map(({ frame }) => frame), ...frames], moves };
}

/** Puts the figures of people on free places in frames that are there already. */
export function peopleToFrames(
  dealt: ReadonlyMap<Frame, readonly Id[]>,
  takenIn: (frame: Id, without: ReadonlySet<Id>) => readonly Rect[],
  { view, newId }: Surroundings,
): ArrangementPlan {
  const known = figuresByPerson(view);
  const moving = new Set([...dealt.values()].flat().flatMap((id) => known.get(id)?.id ?? []));
  const grown: ArrangementPlan['moves'][number][] = [];
  const places = new Map<Id, Place>();
  for (const [frame, people] of dealt) {
    const { x, y, width, height } = frame.props;
    const spots = placesInRows(
      { x, y, width, height },
      figureCell,
      people.length,
      takenIn(frame.id, moving),
    );
    const bottom = Math.max(0, ...spots.map((spot) => spot.y + step.y));
    if (bottom > y + height) {
      grown.push({ op: 'set', object: frame.id, props: { height: Math.ceil(bottom - y) } });
    }
    people.forEach((id, index) => {
      places.set(id, { ...inCell(spots[index] ?? { x, y }), parent: frame.id });
    });
  }
  const { frames, moves } = figuresTo(places, { view, newId });
  return { frames, moves: [...grown, ...moves] };
}

/** Figures that are there move, the others come into being. */
export function figuresTo(
  places: ReadonlyMap<Id, Place>,
  { view, newId }: Surroundings,
): ArrangementPlan {
  const known = figuresByPerson(view);
  const missing = [...places.keys()].filter((id) => !known.has(id));
  const orders = orderRun(highestOrder(view), null, missing.length);
  return {
    frames: missing.flatMap((id, index) => {
      const { x, y, parent } = places.get(id) ?? { x: 0, y: 0, parent: null };
      const place = { x: Math.round(x), y: Math.round(y), parent };
      const operation = creationOfFigure(newId(), id, place, orders[index] ?? '');
      return { operation, title: '' };
    }),
    moves: [...places].flatMap(([id, { x, y, parent }]) => {
      const figure = known.get(id);
      if (figure === undefined) return [];
      const props = { x: Math.round(x), y: Math.round(y), parent };
      return [{ op: 'set' as const, object: figure.id, props }];
    }),
  };
}
