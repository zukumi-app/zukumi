import {
  figureLabel,
  holderAt,
  kinds,
  orderBetween,
  placeGap,
  placesInRows,
  type BoardObject,
  type CreateOperation,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Point,
  type Rect,
} from '@zukumi/model';
import { highestOrder } from '../connection/adoption';

export const figureSize = figureExtent();

function figureExtent(): { readonly width: number; readonly height: number } {
  const { width, height } = kinds.person_figure.size({
    ...kinds.person_figure.defaults(),
    x: 0,
    y: 0,
    order: '',
  });
  return { width, height: Number(height) };
}

/** What a figure takes among others, so that no name runs into the next one. */
export const figureCell = {
  width: figureLabel.width - placeGap,
  height: figureSize.height + figureLabel.distance + figureLabel.height,
};
const indent = (figureCell.width - figureSize.width) / 2;

/** Where the figure stands in its cell. */
export function inCell({ x, y }: Point): Point {
  return { x: x + indent, y };
}

/** The board a figure comes onto. */
export interface FigureBoard {
  readonly view: DocumentView;
  readonly newId: () => Id;
}

/** Always a new one. Whoever wants to move a figure pulls the figure itself. */
function figureAt(
  person: Id,
  { x, y }: Point,
  parent: Id | null,
  { view, newId }: FigureBoard,
): CreateOperation {
  const place = { x: Math.round(x), y: Math.round(y), parent };
  return creationOfFigure(newId(), person, place, orderBetween(highestOrder(view), null));
}

export function creationOfFigure(
  object: Id,
  person: Id,
  place: Point & { readonly parent: Id | null },
  order: string,
): CreateOperation {
  const props = {
    ...kinds.person_figure.defaults(),
    ...place,
    person,
    order,
  };
  return { op: 'create', object, kind: 'person_figure', props };
}

/** Where a figure begins that stands around a point. */
export function cornerAround({ x, y }: Point): Point {
  return { x: x - figureSize.width / 2, y: y - figureSize.height / 2 };
}

/** Kinds a person can be dropped on. Anywhere else a figure comes to stand. */
export const assignableTargets = ['note', 'card', 'shape'] as const;
export const personTargets = [...assignableTargets, 'frame'] as const;

/** Puts a figure of a person around the point, into the frame there if it is one. */
export function dropPerson(
  person: Id,
  target: BoardObject | undefined,
  at: Point,
  board: FigureBoard,
): CreateOperation {
  const corner = cornerAround(at);
  const parent =
    target?.kind === 'frame'
      ? target.id
      : holderAt({ ...corner, ...figureSize }, new Set(), board.view);
  return figureAt(person, corner, parent, board);
}

/** Puts a figure on a free place within a frame. */
export function figureInFrame(
  person: Id,
  frame: ObjectOf<'frame'>,
  taken: readonly Rect[],
  board: FigureBoard,
): CreateOperation {
  const [place = frame.props] = placesInRows(frame.props, figureCell, 1, taken);
  return figureAt(person, inCell(place), frame.id, board);
}
