import {
  type BoardObject,
  type DocumentView,
  type Operation,
  type SentOperation,
  creationLike,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { openOrders } from './open-orders';

/** Two open shapes that everybody sees, one layer above the other. */
const ground = boardObject('shape', { order: 'V00000' }, { id: 'ground' });
const top = boardObject('shape', { order: 'V00001' }, { id: 'top' });

function boardOf(...objects: BoardObject[]): DocumentView {
  const byId = new Map<string, BoardObject>(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() };
}

function create(object: string, order: string): Operation {
  return creationLike(boardObject('shape', { order }), object);
}

function set(object: string, props: Record<string, unknown>): Operation {
  return { op: 'set', object, props };
}

const ordersOf = (operations: readonly SentOperation[]): unknown[] =>
  operations.map((operation) => 'props' in operation && operation.props['order']);

it('WRK-05 AK3: with an object made above own hidden notes should not count their layers', () => {
  // Three hidden notes lie between.
  const operations = openOrders([create('new', 'V00005')], boardOf(ground, top));

  expect(ordersOf(operations)).toEqual(['V00002']);
});

it('WRK-05 AK3: with the first open object should give it the first layer', () => {
  expect(ordersOf(openOrders([create('new', 'V00003')], boardOf()))).toEqual(['V00000']);
});

it('WRK-05 AK3: with several objects pasted among hidden notes should leave no gaps and keep their order', () => {
  const pasted = [create('upper', 'V00009'), create('lower', 'V00004')];

  const operations = openOrders(pasted, boardOf(ground, top));

  expect(ordersOf(operations)).toEqual(['V00003', 'V00002']);
});

it('WRK-05 AK3: with an object laid on an own hidden note should tell only where it lies', () => {
  const operations = openOrders([set('top', { x: 300, order: 'V00004' })], boardOf(ground, top));

  expect(operations).toEqual([set('top', { x: 300 })]);
});

it('with nothing left to change should leave the change out', () => {
  expect(openOrders([set('top', { order: 'V00004' })], boardOf(ground, top))).toEqual([]);
});

it('with an object brought to another open layer should still do so', () => {
  const operations = openOrders([set('ground', { order: 'V00006' })], boardOf(ground, top));

  expect(ordersOf(operations)).toEqual(['V00002']);
});

it('with changes that concern no layer should return them as they are', () => {
  const operations = [set('top', { x: 5 }), { op: 'delete', object: 'ground' } as const];

  expect(openOrders(operations, boardOf(ground, top))).toBe(operations);
});
