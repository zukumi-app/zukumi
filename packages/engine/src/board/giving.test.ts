import type { BoardObject, ObjectKind } from '@zukumi/model';
import { expect, it } from 'vitest';
import { looseObject, testObject } from '../test-support.ts';
import { setUp, type TestSetUp } from './test-support.ts';

/** Its middle lies at 236, 336 on the screen. */
const figure = testObject('f', 'person_figure', { x: -300, y: 0, person: 'mira', order: 'W00000' });
/** From 700, 100 on the screen. */
const target = (kind: ObjectKind, props: object = {}): BoardObject =>
  testObject('t', kind, { x: 200, y: -200, ...props });
const FIGURE = [236, 336] as const;
const TARGET = [740, 140] as const;
const FREE = [300, 500] as const;

function drag(
  { send }: TestSetUp,
  to: readonly [number, number],
  event: Partial<PointerEvent> = {},
): void {
  send('pointerdown', ...FIGURE, event);
  send('pointermove', ...to, event);
}

const given = { type: 'give', person: 'mira', object: 't' };

it.each(['note', 'card', 'shape'] as const)(
  'WRK-09 AK11: with a figure of the board dropped on a %s should give it to the person and stay where it stood',
  (kind) => {
    const board = setUp(figure, target(kind));

    drag(board, TARGET);
    const aimed = board.interaction.aimedAt;
    board.send('pointerup', ...TARGET);

    expect(aimed).toBe('t');
    expect(board.intents).toEqual([given]);
    expect([board.hand.held, board.interaction.aimedAt]).toEqual([null, null]);
  },
);

it('WRK-11 AK1: with a figure dropped on a note beside the slide should move it', () => {
  const around = { x: -400, y: -100, width: 500, height: 400 };
  const board = setUp(figure, target('note'), testObject('slide', 'frame', around));
  board.settings.slide = 'slide';

  drag(board, TARGET);
  const aimed = board.interaction.aimedAt;
  board.send('pointerup', ...TARGET);

  expect(aimed).toBeNull();
  expect(board.intents.map(({ type }) => type)).not.toContain('give');
});

it('WRK-09 AK11: with a connected figure dropped on a note should leave the connector alone', () => {
  const [start, end] = ['f', 'a'].map((object) => ({ object, anchor: null, x: 0, y: 0 }));
  const board = setUp(figure, target('note'), looseObject('c', 'connector', { start, end }));

  drag(board, TARGET);
  board.send('pointerup', ...TARGET);

  expect(board.intents).toEqual([given]);
});

it('WRK-09 AK11: with a finger should give a selected figure as well', () => {
  const board = setUp(figure, target('note'));
  board.selection.set(['f'], 'pointer');

  drag(board, TARGET, { pointerType: 'touch' });
  board.send('pointerup', ...TARGET, { pointerType: 'touch' });

  expect(board.intents).toEqual([given]);
});

it('WRK-09 AK11: with the pointer beyond the note again should move the figure', () => {
  const board = setUp(figure, target('note'));

  drag(board, TARGET);
  board.send('pointermove', ...FREE);
  const aimed = board.interaction.aimedAt;
  board.send('pointerup', ...FREE);

  expect(aimed).toBeNull();
  expect(board.intents).toMatchObject([
    { type: 'commit', operations: [{ op: 'set', object: 'f' }] },
  ]);
});

it('WRK-09 AK11: with Escape over a note should change nothing', () => {
  const board = setUp(figure, target('note'));

  drag(board, TARGET);
  board.interaction.run({ type: 'cancel' });

  expect(board.intents).toEqual([]);
  expect([board.hand.held, board.interaction.aimedAt]).toEqual([null, null]);
});

it.each([
  ['a locked note', target('note', { locked: true }), {}],
  ['a protected note', target('note', { protected: true }), {}],
  ['a text', target('text'), {}],
  ['a frame', target('frame'), {}],
  ['a note while nobody can be put in charge', target('note'), { asksAssignee: false }],
])('WRK-09 AK11: with a figure dropped on %s should move it', (_, below, settings) => {
  const board = setUp(figure, below);
  Object.assign(board.settings, settings);

  drag(board, TARGET);
  board.send('pointerup', ...TARGET);

  expect(board.intents).toMatchObject([
    { type: 'commit', operations: [{ op: 'set', object: 'f' }] },
  ]);
});

it('WRK-04 AK2: with a figure dropped on a note only this person sees should move it', () => {
  const board = setUp(figure, target('note'));
  board.settings.apart = { has: (id) => id === 't', takesNotes: false };

  drag(board, TARGET);
  board.send('pointerup', ...TARGET);

  expect(board.intents.map(({ type }) => type)).toEqual(['commit']);
});

it('WRK-09 AK11: with several objects selected should move all of them', () => {
  const board = setUp(figure, target('note'));
  board.selection.set(['f', 'a'], 'pointer');

  drag(board, TARGET);
  board.send('pointerup', ...TARGET);

  expect(board.intents.map(({ type }) => type)).toEqual(['commit']);
});

it('WRK-09 AK11: with Alt held should lay down a copy of the figure', () => {
  const board = setUp(figure, target('note'));

  drag(board, TARGET, { altKey: true });
  board.send('pointerup', ...TARGET, { altKey: true });

  expect(board.intents).toMatchObject([{ type: 'duplicate', objects: ['f'] }]);
});

it('WRK-09 AK11: with the arrow keys onto a note should only move the figure', () => {
  const board = setUp(figure, target('note', { x: -290, y: -10 }));
  board.selection.set(['f'], 'keyboard');

  board.interaction.run({ type: 'nudge', dx: 10, dy: 0 });

  expect(board.intents.map(({ type }) => type)).toEqual(['commit']);
});

it('WRK-09 AK11: with a figure that stands on a shape should move there, and give it after leaving it', () => {
  const ground = target('shape', { x: -400, y: -100, width: 400, height: 400 });
  const [within, back] = [setUp(ground, figure), setUp(ground, figure)];

  drag(within, [260, 380]);
  within.send('pointerup', 260, 380);
  drag(back, [900, 580]);
  back.send('pointermove', 260, 380);
  back.send('pointerup', 260, 380);

  expect(within.intents.map(({ type }) => type)).toEqual(['commit']);
  expect(back.intents).toEqual([given]);
});
