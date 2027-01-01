import type { BoardObject } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { testMeasure, testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';

/** A note from 700, 100 to 900, 300 on the screen, with the name at the lower right. */
const note = (props: object = {}): BoardObject =>
  testObject('n', 'note', { x: 200, y: -200, assignee: 'p', ...props }, 'Kasse');
/** A card with the same corner. */
const card = (props: object = {}): BoardObject =>
  testObject('n', 'card', { x: 200, y: -200, assignee: 'p', ...props }, 'Kasse');
const NAME = [870, 288] as const;
/** A shape from 700, 100 to 880, 220 on the screen. */
const shape = (props: object = {}): BoardObject =>
  testObject('n', 'shape', { x: 200, y: -200, assignee: 'p', ...props });

function open(object: BoardObject, name: string | null = 'Person B') {
  const board = setUp(object);
  board.scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  board.scene.setCaptionTools({ language: 'de', personName: () => name });
  for (const entry of board.scene.layers) board.scene.layOut(entry);
  return board;
}

type Board = ReturnType<typeof open>;

function press({ send }: Board, x: number, y: number, event: Partial<PointerEvent> = {}): void {
  send('pointerdown', x, y, event);
  send('pointerup', x, y, event);
}

/** Where the circle of the person stands on the screen. */
function nameOn({ scene }: Board): readonly [number, number] {
  const entry = scene.get('n');
  const [circle] = entry === undefined ? [] : scene.assigneesOn(entry);
  if (circle === undefined) throw new Error('The object names nobody');
  return [500 + circle.center.x, 300 + circle.center.y];
}

it('WRK-09 AK7: with a click on the name should ask who shall take care of it, and nothing else', () => {
  const board = open(note());

  press(board, ...NAME);

  expect(board.intents).toEqual([
    { type: 'choose_assignee', object: 'n', at: { x: NAME[0], y: NAME[1] } },
  ]);
  expect(board.selection.ids).toEqual([]);
});

it('WRK-09 AK7: with a second click on the name should not begin to write', () => {
  const board = open(note());

  press(board, ...NAME);
  press(board, ...NAME);

  expect(board.intents.map(({ type }) => type)).toEqual(['choose_assignee', 'choose_assignee']);
});

it('WRK-09 AK7: with a click on the name of a card should ask as well', () => {
  const board = open(card());

  press(board, ...nameOn(board));

  expect(board.intents).toMatchObject([{ type: 'choose_assignee', object: 'n' }]);
});

it.each([
  ['within a shape', {}],
  ['within a shape without fill', { fill: 'none' }],
  ['below a diamond', { variant: 'diamond' }],
])('WRK-09 AK7, OBJ-14 AK12: with a click on the name %s should ask as well', (...[, props]) => {
  const board = open(shape(props));

  press(board, ...nameOn(board));

  expect(board.intents).toMatchObject([{ type: 'choose_assignee', object: 'n' }]);
  expect(board.selection.ids).toEqual([]);
});

it('WRK-09 AK8, OBJ-14 AK12: with the name pulled off a shape should leave the shape', () => {
  const board = open(shape({ variant: 'ellipse' }));

  board.send('pointerdown', ...nameOn(board));
  board.send('pointermove', 600, 400);

  expect(board.intents).toMatchObject([{ type: 'take_assignee', object: 'n' }]);
  expect(board.hand.held).toBeNull();
});

it('OBJ-14 AK12: with a click beside the name below a shape should select nothing', () => {
  const board = open(shape({ variant: 'ellipse' }));
  const [x, y] = nameOn(board);

  press(board, x - 80, y);

  expect(board.selection.ids).toEqual([]);
  expect(board.intents).toEqual([]);
});

it('WRK-09 AK7: with a note turned and larger should still find its name', () => {
  const board = open(note({ scale: 2, rotation: 90 }));
  const [a, b, c, d, e, f] = board.scene.get('n')?.matrix ?? [1, 0, 0, 1, 0, 0];
  const [x, y] = [340, 376];

  press(board, a * x + c * y + e + 500, b * x + d * y + f + 300);

  expect(board.intents).toMatchObject([{ type: 'choose_assignee', object: 'n' }]);
});

it('OBJ-09 AK7: with nobody to be asked for should select the note with a click on the name, and write with a second one', () => {
  const board = open(note());
  board.settings.asksAssignee = false;

  press(board, ...NAME);
  const selected = board.selection.ids;
  press(board, ...NAME);

  expect(selected).toEqual(['n']);
  expect(board.intents).toMatchObject([{ type: 'write', object: { id: 'n' } }]);
});

it('OBJ-09 AK7: with nobody to be asked for should still let the name be pulled off, and show it', () => {
  const board = open(note());
  board.settings.asksAssignee = false;
  board.send('pointermove', ...NAME);
  const cursor = board.cursor();

  board.send('pointerdown', ...NAME);
  board.send('pointermove', 600, 400);

  expect(cursor).toBe('grab');
  expect(board.intents).toMatchObject([{ type: 'take_assignee', object: 'n' }]);
});

it('WRK-09 AK7: with a click beside the name should select the note as always', () => {
  const board = open(note());

  press(board, 720, 288);

  expect(board.intents).toEqual([]);
  expect(board.selection.ids).toEqual(['n']);
});

it('WRK-09 AK8: with the name pulled away should hand over the pointer and leave the note', () => {
  const board = open(note());

  board.send('pointerdown', ...NAME);
  board.send('pointermove', 600, 400);
  board.send('pointerup', 600, 400);

  expect(board.intents).toEqual([
    { type: 'take_assignee', object: 'n', person: 'p', pointer: 1, at: { x: 600, y: 400 } },
  ]);
  expect(board.hand.held).toBeNull();
});

it('WRK-09 AK8: with a finger on a note that is not selected should move the view', () => {
  const board = open(note());
  const finger = { pointerType: 'touch' } as const;

  board.send('pointerdown', ...NAME, finger);
  board.send('pointermove', 600, 400, finger);
  board.send('pointermove', 610, 410, finger);

  expect(board.viewport.camera.view.center).not.toEqual({ x: 0, y: 0 });
  expect(board.intents).toEqual([]);
});

it('WRK-09 AK8: with a finger on a selected note should pull the name away', () => {
  const board = open(note());
  board.selection.set(['n'], 'pointer');

  board.send('pointerdown', ...NAME, { pointerType: 'touch' });
  board.send('pointermove', 600, 400, { pointerType: 'touch' });

  expect(board.intents).toMatchObject([{ type: 'take_assignee', object: 'n' }]);
});

it('WRK-09 AK7: with Shift held should add the note to the selection instead', () => {
  const board = open(note());
  board.selection.set(['a'], 'pointer');

  press(board, ...NAME, { shiftKey: true });

  expect(board.selection.ids).toEqual(['a', 'n']);
  expect(board.intents).toEqual([]);
});

it.each([
  ['a locked note', { locked: true }, 'Person B', false],
  ['a protected note', { protected: true }, 'Person B', false],
  ['nobody in charge', { assignee: null }, 'Person B', false],
  ['no right to edit', {}, 'Person B', true],
  ['no names shown to anybody', {}, null, false],
])('WRK-09 AK7: with %s should ask nothing', (...[, props, name, readOnly]) => {
  const board = open(note(props), name);
  board.settings.readOnly = readOnly;

  press(board, ...NAME);

  expect(board.intents).toEqual([]);
});

it('WRK-09 AK7: with a name too small to read should select the note', () => {
  const board = open(note());
  board.viewport.camera.zoom(0.2, { x: NAME[0], y: NAME[1] });

  press(board, ...NAME);

  expect(board.intents).toEqual([]);
  expect(board.selection.ids).toEqual(['n']);
});

it('WRK-09 AK7: with the person changed by others during the click should ask nothing', () => {
  const board = open(note());

  board.send('pointerdown', ...NAME);
  board.document.put(note({ assignee: null }));
  board.scene.refresh(['n']);
  for (const entry of board.scene.layers) board.scene.layOut(entry);
  board.send('pointerup', ...NAME);

  expect(board.intents).toEqual([]);
});

describe('whose person in charge is named', () => {
  it('NOT-08 AK4: with the pointer on the circle should name its person, and nobody beside it', () => {
    const board = open(note());

    board.send('pointermove', ...NAME);
    const over = board.interaction.named;
    board.send('pointermove', 720, 288);

    expect([over, board.interaction.named]).toEqual([{ object: 'n', people: ['p'] }, null]);
  });

  it('NOT-08 AK4: with the focus on a note should name its person', () => {
    const board = open(note());

    board.selection.set(['n'], 'keyboard');

    expect(board.interaction.named).toEqual({ object: 'n', people: null });
  });

  it('NOT-08 AK4: with a finger on the note should name its person', () => {
    const board = open(note());

    press(board, 720, 288, { pointerType: 'touch' });

    expect(board.interaction.named).toEqual({ object: 'n', people: null });
  });

  it.each([{ locked: true }, {}])(
    'NOT-08 AK4: with nothing to change should still name them',
    (props) => {
      const board = open(note(props));
      board.settings.readOnly = true;

      board.send('pointermove', ...NAME);

      expect(board.interaction.named).toMatchObject({ object: 'n' });
      expect(board.cursor()).toBe('default');
    },
  );

  it('NOT-08 AK4: with the circle pulled away should name nobody', () => {
    const board = open(note());

    board.send('pointerdown', ...NAME);
    board.send('pointermove', 600, 400);

    expect(board.interaction.named).toBeNull();
  });
});

it('WRK-09 AK7: with the pointer over the name should show that it can be pressed', () => {
  const board = open(note());

  board.send('pointermove', ...NAME);

  expect(board.cursor()).toBe('pointer');
  expect(board.interaction.isOverAssignee).toBe(true);
});
