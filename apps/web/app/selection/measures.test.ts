import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { measureCommand, measuresOf } from './measures';

const box = { x: 10.4, y: 20.6, width: 180, height: 120 };
const outer = { x: 0.5, y: 10.2, width: 200, height: 141 };
const namesFor = (...input: Parameters<typeof boardObject>) =>
  measuresOf(boardObject(...input), box, outer).map(({ name }) => name);

it('ZFL-06 AK3: with a turned shape should name its own size and the place of the area around it', () => {
  const measures = measuresOf(boardObject('shape', { rotation: 30 }), box, outer);

  expect(measures.map(({ name, value }) => [name, value])).toEqual([
    ['width', 180],
    ['height', 120],
    ['x', 1],
    ['y', 10],
    ['rotation', 30],
  ]);
});

it('ZFL-06 AK3: with other kinds should leave out what they cannot change', () => {
  expect(namesFor('text')).toEqual(['width', 'height', 'x', 'y', 'rotation']);
  expect(namesFor('card')).toEqual(['width', 'x', 'y']);
  expect(namesFor('frame')).toEqual(['width', 'height', 'x', 'y']);
});

it('ZFL-09 AK2: with a frame that has to stay should only offer its size', () => {
  const measures = measuresOf(boardObject('frame'), box, outer, true);

  expect(measures.map(({ name }) => name)).toEqual(['width', 'height']);
});

it('ZFL-06 AK3: with one value entered should leave the other one between two units', () => {
  expect(measureCommand('x', 40, outer)).toEqual({ type: 'move_to', x: 40, y: 10.2 });
  expect(measureCommand('height', 90, outer)).toEqual({ type: 'resize', height: 90 });
});

it.each([
  [370, 10],
  [-90, 270],
  [360, 0],
])('ZFL-06 AK3: with an angle of %i degrees should turn to %i', (entered, rotation) => {
  expect(measureCommand('rotation', entered, outer)).toEqual({ type: 'turn_to', rotation });
});

it('OBJ-04: with a connector should offer its bend, unless it is straight or led by points', () => {
  expect(namesFor('connector', { route: 'elbow' })).toEqual(['bend']);
  expect(namesFor('connector', { route: 'curved' })).toEqual(['bend']);
  expect(namesFor('connector', { route: 'straight' })).toEqual([]);
  const points = [{ at: 0.5, x: 0, y: 60 }];
  expect(namesFor('connector', { route: 'curved', points })).toEqual([]);
});

it('ZFL-06 AK3: with a width or a place from the top entered should change nothing else', () => {
  expect(measureCommand('width', 90, outer)).toEqual({ type: 'resize', width: 90 });
  expect(measureCommand('y', 40, outer)).toEqual({ type: 'move_to', x: 0.5, y: 40 });
});
