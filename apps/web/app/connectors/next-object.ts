import {
  newObject,
  outerRect,
  shapeStartSize,
  type BoardObject,
  type CreateOperation,
  type Id,
  type ObjectOf,
  type Point,
  type Rect,
} from '@zukumi/model';
import type { Templates } from '../toolbar/templates';

export const nextChoices = ['same', 'diamond', 'note', 'text'] as const;
export type NextChoice = (typeof nextChoices)[number];

export type ConnectorCreation = Extract<CreateOperation, { kind: 'connector' }>;

/** An object without text that shows what the person has chosen. It is not on the board. */
export function nextObject(
  choice: NextChoice,
  from: BoardObject,
  templates: Templates,
): BoardObject {
  switch (choice) {
    case 'same':
      return from.kind === 'note' || from.kind === 'shape'
        ? emptied(from)
        : madeFrom(templates.shape);
    case 'diamond':
      return from.kind === 'shape' ? diamondLike(from) : diamondLike(madeFrom(templates.shape));
    case 'note':
    case 'text':
      return madeFrom(templates[choice]);
  }
}

/** Place for the object at the end of a connector, so that its nearest side meets the end. */
export function cornerAt(
  start: Point,
  end: Point,
  { width, height }: Pick<Rect, 'width' | 'height'>,
): Point {
  const way = { x: end.x - start.x, y: end.y - start.y };
  if (Math.abs(way.x) >= Math.abs(way.y)) {
    return { x: way.x < 0 ? end.x - width : end.x, y: end.y - height / 2 };
  }
  return { x: end.x - width / 2, y: way.y < 0 ? end.y - height : end.y };
}

/** How far the object has to move to lie at the end of the connector. */
export function wayToEnd(object: BoardObject, { props }: ConnectorCreation): Point {
  const rect = outerRect(object, () => undefined);
  const corner = cornerAt(props.start, props.end, rect);
  return { x: corner.x - rect.x, y: corner.y - rect.y };
}

/** The connector with its open end at an object, at whatever side is nearest. */
export function endingAt(connector: ConnectorCreation, object: Id): ConnectorCreation {
  const { props } = connector;
  return { ...connector, props: { ...props, end: { ...props.end, object, anchor: null } } };
}

function emptied(object: BoardObject): BoardObject {
  // A single object needs no group of its own.
  return { ...object, props: { ...object.props, groups: [] }, texts: {} } as BoardObject;
}

function diamondLike(shape: BoardObject): BoardObject {
  const props = { variant: 'diamond', ...shapeStartSize('diamond') } as const;
  const { props: before, ...others } = emptied(shape) as BoardObject & ObjectOf<'shape'>;
  return { ...others, props: { ...before, ...props } };
}

function madeFrom({ kind, props }: Templates['note' | 'shape' | 'text']): BoardObject {
  // Kind and properties come from the same template.
  const operation = {
    op: 'create',
    object: crypto.randomUUID(),
    kind,
    props: { ...props, x: 0, y: 0, order: 'V00000' },
  } as CreateOperation;
  const object = newObject(operation, null, 0);
  if (object === null) throw new Error('The template of a tool is not valid');
  return object;
}
