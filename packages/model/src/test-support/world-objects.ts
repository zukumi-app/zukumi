import type { Id } from '../base.ts';
import type { ConnectorEnd } from '../kinds/connector.ts';
import { kinds, type ObjectKind } from '../kinds/index.ts';
import type { BoardObject } from '../objects.ts';
import type { CreateOperation, Operation } from '../operations.ts';
import { orderBetween } from '../order.ts';
import type { Tab } from './tab.ts';
import { createKindOf } from './factories.ts';

export function visibleObjects({ client }: Tab): BoardObject[] {
  return [...client.ids()].flatMap((id) => client.get(id) ?? []);
}

export function onObject(actor: Tab, number: number, act: (object: Id) => void): void {
  const ids = [...actor.client.ids()];
  const id = ids[number % Math.max(ids.length, 1)];
  if (id !== undefined) act(id);
}

export function onKind(
  actor: Tab,
  kind: ObjectKind,
  number: number,
  act: (object: BoardObject) => void,
): void {
  const found = visibleObjects(actor).filter((object) => object.kind === kind);
  const object = found[number % Math.max(found.length, 1)];
  if (object !== undefined) act(object);
}

export function framesOf({ client }: Tab): Id[] {
  return [...client.ids()].filter((id) => client.get(id)?.kind === 'frame');
}

export function holderOf({ client }: Tab, id: Id): Id | null {
  return client.get(id)?.props.parent ?? null;
}

export function isConnectable({ client }: Tab, id: Id): boolean {
  const object = client.get(id);
  return object !== undefined && kinds[object.kind].abilities.connectable;
}

export function moveTo(actor: Tab, object: Id, x: number): Operation {
  const isLine = actor.client.get(object)?.kind === 'connector';
  const start: ConnectorEnd = { object: null, anchor: null, x, y: 0 };
  return { op: 'set', object, props: isLine ? { start } : { x } };
}

export function createKind(
  kind: 'frame' | 'table' | 'stroke' | 'mindmap_node',
  object: Id,
): CreateOperation {
  return createKindOf(object, kind, { x: 0, y: 0, order: orderBetween(null, null) });
}

export function connect(object: Id, start: Id, end: Id): CreateOperation {
  const to = (id: Id): ConnectorEnd => ({ object: id, anchor: null, x: 0, y: 0 });
  const place = { x: 0, y: 0, order: orderBetween(null, null) } as const;
  const props = { ...kinds.connector.defaults(), ...place, start: to(start), end: to(end) };
  return { op: 'create', object, kind: 'connector', props };
}
