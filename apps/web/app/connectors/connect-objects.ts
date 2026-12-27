import {
  connectorEnds,
  kinds,
  newObject,
  type BoardObject,
  type CreateOperation,
  type DocumentView,
  type Id,
  type MeasuredHeight,
} from '@zukumi/model';
import type { Templates } from '../toolbar/templates';

export function isConnectable({ kind }: BoardObject): boolean {
  return kinds[kind].abilities.connectable;
}

export interface NewConnector {
  readonly id: Id;
  readonly from: Id;
  readonly to: Id;
  readonly order: string;
  readonly template: Templates['connector'];
}

/**
 * A connector between two objects, at whatever sides are nearest. The points of contact are saved
 * too, for the time when one of the objects is gone.
 */
export function connectOperation(
  { id, from, to, order, template }: NewConnector,
  view: DocumentView,
  height: MeasuredHeight,
): CreateOperation {
  const end = (object: Id) => ({ object, anchor: null, x: 0, y: 0 });
  const operation = {
    op: 'create',
    object: id,
    kind: 'connector',
    props: { ...template.props, x: 0, y: 0, order, start: end(from), end: end(to) },
  } as const satisfies CreateOperation;
  const connector = newObject(operation, null, 0);
  if (connector?.kind !== 'connector') throw new Error('The template of a tool is not valid');
  const ends = connectorEnds(connector, (key) => view.get(key), height);
  const { start, end: last } = operation.props;
  return {
    ...operation,
    props: {
      ...operation.props,
      start: { ...start, x: ends.start.x, y: ends.start.y },
      end: { ...last, x: ends.end.x, y: ends.end.y },
    },
  };
}
