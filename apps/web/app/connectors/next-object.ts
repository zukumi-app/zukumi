import {
  creationOf,
  newObject,
  outerRect,
  shapeStartSize,
  type BoardObject,
  type CreateOperation,
  type Id,
  type ObjectKind,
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
      if (from.kind === 'note') return emptied(from);
      return from.kind === 'shape' ? emptied(from) : madeFrom(templates.shape);
    case 'diamond':
      if (from.kind === 'shape') return diamondLike(from);
      return madeFrom({ kind: 'shape', props: { ...templates.shape.props, ...diamond } });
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

/** The same without its text. A single object needs no group of its own. */
function emptied<K extends ObjectKind>(object: ObjectOf<K>): ObjectOf<K> {
  return { ...object, props: { ...object.props, groups: [] }, texts: {} };
}

const diamond = { variant: 'diamond', ...shapeStartSize('diamond') } as const;

function diamondLike(shape: ObjectOf<'shape'>): ObjectOf<'shape'> {
  const { props, ...others } = emptied(shape);
  return { ...others, props: { ...props, ...diamond } };
}

function madeFrom(template: Templates['note' | 'shape' | 'text']): BoardObject {
  const creation = creationOf(template, crypto.randomUUID(), { x: 0, y: 0, order: 'V00000' });
  const object = newObject(creation, null, 0);
  if (object === null) throw new Error('The template of a tool is not valid');
  return object;
}
