import { expect, it } from 'vitest';
import { testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';

/** A note from 700, 100 to 900, 300 on the screen. */
function open() {
  const board = setUp(testObject('n', 'note', { x: 200, y: -200 }));
  board.interaction.run({ type: 'pick_objects', on: true });
  return board;
}

it('OBJ-09 AK5: with objects asked for should only say which one was clicked, also with a double click', () => {
  const board = open();

  for (const type of ['pointerdown', 'pointerup', 'pointerdown', 'pointerup'] as const) {
    board.send(type, 800, 200);
  }

  expect(board.intents).toEqual([
    { type: 'pick', object: 'n' },
    { type: 'pick', object: 'n' },
  ]);
  expect(board.selection.ids).toEqual([]);
});

it('OBJ-09 AK5: with a click beside everything should say nothing', () => {
  const board = open();

  board.send('pointerdown', 300, 500);
  board.send('pointerup', 300, 500);

  expect(board.intents).toEqual([]);
});

it('OBJ-09 AK5: with a drag that begins on an object should move the view and not the object', () => {
  const board = open();

  board.send('pointerdown', 800, 200);
  board.send('pointermove', 700, 200);
  board.send('pointermove', 690, 200);
  board.send('pointerup', 690, 200);

  expect(board.viewport.camera.view.center.x).toBeGreaterThan(0);
  expect(board.intents).toEqual([]);
});

it('OBJ-09 AK5: with the object in focus opened by key should pick it instead of writing', () => {
  const board = open();
  board.interaction.run({ type: 'focus_next' });

  board.interaction.run({ type: 'open_focused' });

  expect(board.intents).toMatchObject([{ type: 'pick' }]);
});

it('OBJ-09 AK5: with nothing asked for any more should select again', () => {
  const board = open();
  board.interaction.run({ type: 'pick_objects', on: false });

  board.send('pointerdown', 800, 200);
  board.send('pointerup', 800, 200);

  expect(board.selection.ids).toEqual(['n']);
});
