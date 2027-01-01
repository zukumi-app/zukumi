import { expect, it } from 'vitest';
import { testMeasure, testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';

const [ada, ben, cleo, dora] = [1, 2, 3, 4].map(
  (number) => `00000000-0000-4000-8000-00000000000${String(number)}`,
);
const everybody = Object.fromEntries(
  [ada, ben, cleo, dora].map((person, index) => [
    `assignees/${String(person)}`,
    { rank: `V0000${String(index)}` },
  ]),
);

/** From 700, 100 to 900, 300 on the screen. */
function open() {
  const board = setUp(testObject('n', 'note', { x: 200, y: -200, ...everybody }, 'Kasse'));
  board.scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  board.scene.setCaptionTools({ language: 'de', personName: (person) => person });
  for (const entry of board.scene.layers) board.scene.layOut(entry);
  return board;
}

/** Where one of the circles stands on the screen. */
function circleOn({ scene }: ReturnType<typeof open>, index: number): [number, number] {
  const entry = scene.get('n');
  const circle = entry === undefined ? undefined : scene.assigneesOn(entry)[index];
  if (circle === undefined) throw new Error('There is no such circle.');
  return [500 + circle.center.x, 300 + circle.center.y];
}

it.each([
  ['first circle', 0, [ada]],
  ['second circle', 1, [ben]],
  ['number', 2, [cleo, dora]],
])('NOT-08 AK4: with the pointer on the %s should name only its people', (_, index, people) => {
  const board = open();

  board.send('pointermove', ...circleOn(board, index));

  expect(board.interaction.named).toEqual({ object: 'n', people });
});

it('WRK-09 AK8: with one of the circles pulled off should say whose it is', () => {
  const board = open();

  board.send('pointerdown', ...circleOn(board, 1));
  board.send('pointermove', 600, 400);

  expect(board.intents).toMatchObject([{ type: 'take_assignee', object: 'n', person: ben }]);
  expect(board.hand.held).toBeNull();
});

it('WRK-09 AK8: with the number dragged should move the note, because it names nobody alone', () => {
  const board = open();

  board.send('pointerdown', ...circleOn(board, 2));
  board.send('pointermove', 600, 400);

  expect(board.intents).toEqual([]);
  expect(board.hand.held).not.toBeNull();
});

it('WRK-09 AK7: with a click on the number should ask who shall take care of it', () => {
  const board = open();
  const place = circleOn(board, 2);

  board.send('pointerdown', ...place);
  board.send('pointerup', ...place);

  expect(board.intents).toMatchObject([{ type: 'choose_assignee', object: 'n' }]);
});
