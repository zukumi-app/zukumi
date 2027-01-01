import type { BoardObject, Operation } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';

/** The note "a" reaches from 0, 0 to 200, 200, which is 500, 300 to 700, 500 on the screen. */
const beside = testObject('b', 'note', { x: 300 });
const frame = testObject('f', 'frame', { x: -50, y: -50, width: 700, height: 300 });

type Board = ReturnType<typeof setUp>;

function push(board: Board, from: number, to: number): void {
  board.send('pointerdown', from, 250);
  board.send('pointermove', (from + to) / 2, 250);
  board.send('pointermove', to, 250);
}

const saved = ({ intents }: Board): Operation[] =>
  intents.flatMap((intent) => (intent.type === 'commit' ? intent.operations : []));
const shown = ({ scene }: Board, id: string): BoardObject['props'] | undefined =>
  scene.get(id)?.object.props;

it('ZFL-14: with the tool dragged should push everything beyond the pointer in one step', () => {
  const board = setUp(beside);
  board.interaction.setTool('room', false);

  push(board, 750, 830);
  board.send('pointerup', 830, 250);

  expect(board.intents.filter(({ type }) => type === 'commit')).toHaveLength(1);
  expect(saved(board)).toEqual([{ op: 'set', object: 'b', props: { x: 380, y: 0 } }]);
  expect(board.interaction.tool).toBe('select');
});

it('ZFL-14: with the key held should push whatever the tool, and keep the tool', () => {
  const board = setUp(beside);
  board.interaction.setTool('note', false);
  board.interaction.run({ type: 'hold_room', on: true });

  push(board, 750, 830);
  board.interaction.run({ type: 'hold_room', on: false });
  board.send('pointerup', 830, 250);

  expect(saved(board)).toMatchObject([{ object: 'b', props: { x: 380 } }]);
  expect(board.interaction.tool).toBe('note');
});

it('ZFL-14 AK1: with the line through a frame should show it larger before anything is saved', () => {
  const board = setUp(frame, beside);
  board.interaction.setTool('room', false);

  push(board, 750, 830);

  expect(shown(board, 'f')).toMatchObject({ width: 780 });
  expect(board.interaction.gesture).toBe('room');
  expect(saved(board)).toEqual([]);
});

it('ZFL-14: with Escape should show everything where it was', () => {
  const board = setUp(frame, beside);
  board.interaction.setTool('room', false);
  push(board, 750, 830);

  board.interaction.run({ type: 'cancel' });
  board.send('pointerup', 830, 250);

  expect(shown(board, 'f')).toMatchObject({ width: 700 });
  expect(board.interaction.carriedBy).toEqual({ x: 0, y: 0 });
  expect(saved(board)).toEqual([]);
});

it('ZFL-14: with Shift pressed while dragging should leave nothing of the first direction', () => {
  const board = setUp(frame, beside, testObject('c', 'note', { x: 0, y: 400 }));
  board.interaction.setTool('room', false);

  board.send('pointerdown', 750, 510);
  board.send('pointermove', 790, 515);
  board.send('pointermove', 830, 550);
  board.send('pointermove', 830, 550, { shiftKey: true });

  expect(shown(board, 'f')).toMatchObject({ width: 700, height: 340 });
  expect(board.interaction.carriedBy).toEqual({ x: 0, y: 40 });

  board.send('pointerup', 830, 550, { shiftKey: true });

  expect(board.intents.filter(({ type }) => type === 'commit')).toHaveLength(1);
  expect(saved(board)).toEqual(
    expect.arrayContaining([
      { op: 'set', object: 'c', props: { x: 0, y: 440 } },
      { op: 'set', object: 'f', props: { height: 340 } },
    ]),
  );
});

it('ZFL-14 AK2: with a gap closed further than possible should stop where it touches', () => {
  const board = setUp(beside);
  board.interaction.setTool('room', false);

  push(board, 750, 300);
  board.send('pointerup', 300, 250);

  expect(saved(board)).toMatchObject([{ object: 'b', props: { x: 200 } }]);
});

it('ZFL-14 AK3: with something fixed beyond the line should mark it and leave it', () => {
  const locked = testObject('c', 'note', { x: 600, locked: true });
  const board = setUp(beside, locked, testObject('d', 'note', { x: 900 }));
  board.settings.isFixed = ({ id }) => id === 'b';
  board.interaction.setTool('room', false);

  push(board, 750, 830);
  const marks = board.interaction.roomMarks({ x: -500, y: -300, width: 1000, height: 600 });
  board.send('pointerup', 830, 250);

  expect(marks.map(({ type }) => type)).toEqual(['area', 'frame', 'frame']);
  expect(saved(board)).toMatchObject([{ object: 'd', props: { x: 980 } }]);
});

it('ZFL-14 AK6: with a click between two notes should make room for another one in one step', () => {
  const board = setUp(beside);
  board.interaction.setTool('room', false);

  board.send('pointerdown', 750, 350);
  board.send('pointerup', 750, 350);

  expect(board.intents.filter(({ type }) => type === 'commit')).toHaveLength(1);
  expect(saved(board)).toEqual([{ op: 'set', object: 'b', props: { x: 520, y: 0 } }]);
  expect(board.interaction.tool).toBe('select');
});

it('ZFL-14 AK6: with a click between two rows should make room downwards', () => {
  const board = setUp(testObject('b', 'note', { y: 220 }));
  board.interaction.setTool('room', true);

  board.send('pointerdown', 600, 510);
  board.send('pointerup', 600, 510);

  expect(saved(board)).toEqual([{ op: 'set', object: 'b', props: { x: 0, y: 440 } }]);
  expect(board.interaction.tool).toBe('room');
});

it.each([
  ['a click', [950, 550], 'x'],
  ['a drag to the right', [990, 550], 'x'],
  ['a drag downwards', [950, 590], 'y'],
] as const)(
  'ZFL-14 AK8: with %s behind everything should say so once and keep the tool',
  (...[, [x, y], axis]) => {
    const board = setUp();
    board.interaction.setTool('room', false);

    board.send('pointerdown', 950, 550);
    board.send('pointermove', x, y);
    board.send('pointerup', x, y);

    expect(board.intents.filter(({ type }) => type === 'nothing_beyond')).toEqual([
      { type: 'nothing_beyond', axis },
    ]);
    expect(saved(board)).toEqual([]);
    expect(board.interaction.tool).toBe('room');
  },
);

it('ZFL-14 AK8: with a click above a locked note should say that nothing below can move', () => {
  const board = setUp(testObject('b', 'note', { y: 220, locked: true }));
  board.interaction.setTool('room', false);

  board.send('pointerdown', 600, 510);
  board.send('pointerup', 600, 510);

  expect(board.intents).toContainEqual({ type: 'nothing_beyond', axis: 'y' });
  expect(saved(board)).toEqual([]);
});

it('ZFL-07: with a grid should move by whole steps, with Ctrl freely', () => {
  const board = setUp(beside);
  board.settings.grid = { size: 50 };

  for (const ctrlKey of [false, true]) {
    board.interaction.setTool('room', false);
    board.send('pointerdown', 750, 250);
    board.send('pointermove', 818, 250, { ctrlKey });
    board.send('pointerup', 818, 250, { ctrlKey });
  }

  expect(saved(board)).toMatchObject([{ props: { x: 350 } }, { props: { x: 368 } }]);
});

it('ZFL-14: with no right to edit should push nothing', () => {
  const board = setUp(beside);
  board.settings.readOnly = true;
  board.interaction.setTool('room', false);

  push(board, 750, 830);
  board.send('pointerup', 830, 250);

  expect(board.interaction.gesture).toBe('none');
  expect(saved(board)).toEqual([]);
});

describe('the line before anybody makes room', () => {
  const visible = { x: -500, y: -300, width: 1000, height: 600 };
  const lineOf = (board: Board): unknown =>
    board.interaction.roomMarks(visible).map((mark) => ('rect' in mark ? mark.rect : mark.type));

  it.each([
    ['in a row', beside, [750, 350], { x: 250, y: -300, width: 0, height: 600 }],
    [
      'in a column',
      testObject('b', 'note', { y: 220 }),
      [600, 510],
      { x: -500, y: 210, width: 1000, height: 0 },
    ],
  ] as const)(
    'ZFL-14 AK5: with the pointer between two notes %s should run between them',
    (...[, other, [x, y], line]) => {
      const board = setUp(other);
      board.interaction.setTool('room', false);

      board.send('pointermove', x, y);

      expect(lineOf(board)).toEqual([line]);
      expect(board.interaction.gesture).toBe('none');
    },
  );

  it('ZFL-14 AK5: with the pointer in a frame should look at what lies in it', () => {
    const board = setUp(
      testObject('f', 'frame', { x: -50, y: -50, width: 400, height: 520 }),
      testObject('b', 'note', { y: 220, parent: 'f' }),
    );
    board.interaction.setTool('room', false);

    board.send('pointermove', 600, 510);

    expect(lineOf(board)).toMatchObject([{ y: 210, height: 0 }]);
  });

  it('ZFL-14 AK5: with the key held should show the line until it is let go', () => {
    const board = setUp(beside);
    board.send('pointermove', 750, 350);

    board.interaction.run({ type: 'hold_room', on: true });
    const during = lineOf(board);
    board.interaction.run({ type: 'hold_room', on: false });

    expect(during).toMatchObject([{ x: 250 }]);
    expect(lineOf(board)).toEqual([]);
  });

  it('ZFL-14 AK5: with no right to edit should show none', () => {
    const board = setUp(beside);
    board.settings.readOnly = true;
    board.interaction.setTool('room', false);

    board.send('pointermove', 750, 350);

    expect(lineOf(board)).toEqual([]);
  });
});

describe('making room without a pointer', () => {
  it('ZFL-14, BAR-03: with a distance chosen should show it and save it at the end', () => {
    const board = setUp(beside);

    const session = board.interaction.makeRoom('x');
    session.widen(80);
    const offset = board.interaction.carriedBy;
    session.finish();

    // Without a selection the middle of the view counts, which is the corner of the first note.
    expect(offset).toEqual({ x: 80, y: 0 });
    expect(saved(board)).toMatchObject([{ props: { x: 80 } }, { props: { x: 380 } }]);
    expect(board.interaction.gesture).toBe('none');
  });

  it('ZFL-14: with a click on the board should give up', () => {
    const board = setUp(beside);
    const session = board.interaction.makeRoom('x');
    session.widen(80);

    board.send('pointerdown', 100, 100);
    board.send('pointerup', 100, 100);
    session.finish();

    expect(saved(board)).toEqual([]);
  });

  it('ZFL-14: with the view moved meanwhile should go on', () => {
    const board = setUp(beside);
    const session = board.interaction.makeRoom('x');
    session.widen(80);

    board.send('pointerdown', 100, 100, { button: 1 });
    board.send('pointermove', 150, 100, { button: 1 });
    board.send('pointerup', 150, 100, { button: 1 });
    session.finish();

    expect(saved(board)).toHaveLength(2);
  });

  it('ZFL-14 AK3: with a locked object beyond the line should count it', () => {
    const board = setUp(testObject('b', 'note', { x: 300, locked: true }));

    expect(board.interaction.makeRoom('x').held).toBe(1);
  });
});
