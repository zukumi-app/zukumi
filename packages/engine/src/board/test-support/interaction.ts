import { looseObject, testObject } from '../../test-support.ts';
import { connectorLook, setUp, type TestSetUp } from '../test-support.ts';
import type { BoardObject } from '@zukumi/model';

export const finger = (pointerId: number): Partial<PointerEvent> => ({
  pointerType: 'touch',
  pointerId,
});

export const objects = (): BoardObject[] => [
  testObject('f', 'frame', { x: 400, y: 0, width: 300, height: 300 }),
  testObject('p', 'note', { x: 420, y: 20, parent: 'f', protected: true }),
];

// The note reaches from 500, 300 to 700, 500 on the screen, which is 0, 0 to 200, 200.
export const other = testObject('b', 'note', { x: 300, y: -250 });

/** The note reaches from 500, 300 to 700, 500 on the screen. Its right point is 20 pixels away. */
export const rightPoint = [720, 400] as const;

export const neighbour = testObject('b', 'note', { x: 300 });

/** Runs level through 200, 100 on the screen if it is not bent. */
export function setUpBent(bend: number): TestSetUp {
  const [start, end] = [-400, -200].map((x) => ({ object: null, anchor: null, x, y: -200 }));
  const line = { ...connectorLook, route: 'curved', bend, start, end };
  const board = setUp(looseObject('c', 'connector', line));
  board.selection.set(['c'], 'pointer');
  return board;
}

/** The note reaches from 500, 300 to 700, 500 on the screen. */
export function setUpTool({ keep = false, readOnly = false } = {}): TestSetUp {
  const board = setUp();
  board.settings.readOnly = readOnly;
  board.interaction.setTool('comment', keep);
  return board;
}
