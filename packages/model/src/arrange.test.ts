import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { arrangedOrders } from './arrange.ts';
import type { Id } from './base.ts';
import { limits } from './limits.ts';
import { compareLayer, type BoardObject } from './objects.ts';
import { withProps } from './object-changes.ts';
import { orderBetween } from './order.ts';
import { noteObject, testId } from './test-support/factories.ts';

const seed = 20_261_223;

function layers(...orders: string[]): BoardObject[] {
  return orders.map((order, index) => noteObject(testId(index + 1), { order }));
}

function arranged(objects: readonly BoardObject[], written: readonly Id[]): BoardObject[] {
  const orders = arrangedOrders(objects, new Set(written));
  return objects.map((object) =>
    withProps(object, { order: orders.get(object.id) ?? object.props.order }),
  );
}

function idsByLayer(objects: readonly BoardObject[]): Id[] {
  return objects.toSorted(compareLayer).map(({ id }) => id);
}

it('ZFL-08 AK3: with 5,000 objects put between the same neighbours should keep every key short', () => {
  const [below, above] = layers('V00000', 'V00001');
  if (below === undefined || above === undefined) throw new Error('There are two neighbours');
  let objects = [below, above];
  const expected = [below.id, above.id];

  // Only the neighbourhood matters, which keeps this fast.
  for (let number = 3; number <= 5_002; number += 1) {
    const upper = objects.find(({ id }) => id === expected[1]);
    const lower = objects.find(({ id }) => id === below.id);
    const order = orderBetween(lower?.props.order ?? null, upper?.props.order ?? null);
    const added = noteObject(testId(number), { order });
    objects = arranged([...objects, added], [added.id])
      .toSorted(compareLayer)
      .slice(0, 200);
    expected.splice(1, 0, added.id);
  }

  expect(idsByLayer(objects)).toEqual(expected.slice(0, 200));
  expect(Math.max(...objects.map(({ props }) => props.order.length))).toBeLessThanOrEqual(48);
});

it('ZFL-08 AK3: with two objects created on the same layer should give only the later one a new key', () => {
  const objects = layers('V00000', 'V00001', 'V00001');

  const orders = arrangedOrders(objects, new Set([testId(3)]));

  expect([...orders.keys()]).toEqual([testId(3)]);
});

it('ZFL-08 AK3: with enough room should leave all keys alone', () => {
  const objects = layers('V00000', 'V00001', 'V00002');

  expect(arrangedOrders(objects, new Set([testId(2)])).size).toBe(0);
});

it('ZFL-08 AK3: with equal keys nobody has written now should leave them alone', () => {
  const objects = layers('V00000', 'V00000', 'V00005');

  expect(arrangedOrders(objects, new Set([testId(3)])).size).toBe(0);
});

it('ZFL-08 AK3: with any keys should keep the order and change at most 32 neighbours on each side', async () => {
  const digit = fc.constantFrom('0', '1', 'V', 'z');
  const order = fc
    .tuple(fc.array(digit, { maxLength: 57 }), fc.constantFrom('V00000', 'V00001'))
    .map(([digits, whole]) => (digits.length === 0 ? whole : `${whole}${digits.join('')}1`));
  await fc.assert(
    fc.property(fc.array(order, { minLength: 1, maxLength: 80 }), fc.nat(), (orders, pick) => {
      const objects = layers(...orders);
      const written = testId((pick % objects.length) + 1);

      const after = arranged(objects, [written]);

      expect(idsByLayer(after)).toEqual(idsByLayer(objects));
      const changed = after.filter((object, index) => object.props.order !== orders[index]);
      expect(changed.length).toBeLessThanOrEqual(65);
      expect(after.every(({ props }) => props.order.length <= limits.orderCharacters)).toBe(true);
    }),
    { seed, numRuns: 300 },
  );
});
