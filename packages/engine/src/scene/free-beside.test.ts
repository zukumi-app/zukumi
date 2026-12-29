import type { BoardObject } from '@zukumi/model';
import { expect, it } from 'vitest';
import { TestDocument, testObject } from '../test-support.ts';
import { isFreeBeside } from './free-beside.ts';
import { Scene } from './scene.ts';

const own = testObject('own', 'shape', { order: 'V00002', width: 200, height: 100 });

/** Whether there is room to the right of an object, 40 from its edge. */
function isFree(...others: BoardObject[]): boolean {
  const scene = new Scene(() => undefined);
  scene.load(new TestDocument(own, ...others));
  const entry = scene.get('own');
  if (entry === undefined) throw new Error('There is no such object.');
  return isFreeBeside(scene, entry, { x: 240, y: 50 }, 12);
}

it('OBJ-08 AK4: with nothing beside an object should be free', () => {
  expect(isFree()).toBe(true);
});

it.each([
  ['on the place', 230, false],
  ['reaching just into it', 250, false],
  ['clear of it', 253, true],
])('OBJ-08 AK4: with a note %s should tell whether it is free', (...[, x, free]) => {
  expect(isFree(testObject('other', 'note', { order: 'V00001', x }))).toBe(free);
});

it('OBJ-08 AK4: with a frame or a shape as the ground for the object should be free', () => {
  const ground = { x: -100, y: -100, width: 600, height: 400, order: 'V00001' };

  const free = [
    isFree(testObject('frame', 'frame', ground)),
    isFree(testObject('shape', 'shape', ground)),
  ];

  expect(free).toEqual([true, true]);
});

it('OBJ-08 AK4: with a connector running there should be free', () => {
  const start = { object: null, anchor: null, x: 200, y: 50 };
  const end = { object: null, anchor: null, x: 600, y: 50 };

  expect(isFree(testObject('line', 'connector', { route: 'straight', start, end }))).toBe(true);
});
