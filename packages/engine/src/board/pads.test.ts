import { kinds, type BoardObject } from '@zukumi/model';
import { expect, it } from 'vitest';
import { OpenScene } from '../scene/open-scene.ts';
import { freePlaceNear, takenPlaces } from '../scene/placement.ts';
import { testObject, valueIn } from '../test-support.ts';
import { setUp } from './test-support.ts';

/** Its corner is at (200, 300) on the canvas. */
const pad = (props = {}): BoardObject => testObject('pad', 'pad', { x: -300, y: 0, ...props });
const onPad = { x: 300, y: 400 };

type Board = ReturnType<typeof setUp>;

function drag({ send }: Board, event: Partial<PointerEvent> = {}): void {
  send('pointerdown', onPad.x, onPad.y, event);
  send('pointermove', onPad.x + 50, onPad.y - 200, event);
  send('pointermove', onPad.x + 60, onPad.y - 300, event);
  send('pointerup', onPad.x + 60, onPad.y - 300, event);
}

const created = ({ intents }: Board) =>
  intents.flatMap((intent) =>
    intent.type === 'commit'
      ? intent.operations.flatMap((operation) => (operation.op === 'create' ? [operation] : []))
      : [],
  );

it('NOT-09 AK1: with a drag on a pad should take a note off and go on writing in it', () => {
  const board = setUp(pad({ color: 'mint', format: 'wide', scale: 1.4 }));

  drag(board);

  expect(created(board)).toMatchObject([
    { kind: 'note', props: { color: 'mint', format: 'wide', scale: 1.4, pad: 'pad' } },
  ]);
  expect(board.intents.at(-1)).toMatchObject({ type: 'write', object: { kind: 'note' } });
});

it('NOT-09 AK1: with a finger should take a note off without selecting the pad first', () => {
  const board = setUp(pad());

  drag(board, { pointerType: 'touch' });

  expect(created(board)).toHaveLength(1);
});

it('NOT-09 AK1, ZFL-07 AK2: with Ctrl held from the start should take a note off all the same', () => {
  const board = setUp(pad());

  drag(board, { ctrlKey: true });

  expect(created(board)).toHaveLength(1);
});

it('with the pad selected should move the pad itself', () => {
  const board = setUp(pad());
  board.selection.set(['pad'], 'pointer');

  drag(board);

  expect(created(board)).toEqual([]);
  expect(board.intents).toMatchObject([
    { type: 'commit', operations: [{ op: 'set', object: 'pad' }] },
  ]);
});

it('with a locked pad should still give notes, even if it is selected', () => {
  const board = setUp(pad({ locked: true }));
  board.selection.set(['pad'], 'pointer');

  drag(board);

  expect(created(board)).toHaveLength(1);
});

it('with a click should select the pad and take nothing', () => {
  const board = setUp(pad());

  board.send('pointerdown', onPad.x, onPad.y);
  board.send('pointerup', onPad.x, onPad.y);

  expect(board.selection.ids).toEqual(['pad']);
  expect(created(board)).toEqual([]);
});

it('NOT-09 AK1: with the command should lay a note on free space', () => {
  const board = setUp(pad());
  board.selection.set(['pad'], 'keyboard');

  board.interaction.run({ type: 'take_note' });

  expect(created(board)).toMatchObject([{ props: { x: 0, y: 0, pad: 'pad' } }]);
});

it('NOT-09 AK1, WRK-04 AK8: with an own hidden note in the way should lay the next one beside it', () => {
  // Exactly where the next note goes if nobody counts this one.
  const hidden = testObject('own', 'note', { x: -100, y: -210, order: 'V00009' });
  const board = setUp(pad(), hidden);
  const apart = { has: (id: string) => id === 'own', takesNotes: true };
  board.settings.apart = apart;
  const open = new OpenScene(board.scene, () => apart);
  Object.assign(board.surroundings, {
    freePlace: (size: { width: number; height: number }, kind?: string) =>
      freePlaceNear(
        { x: 0, y: 0 },
        size,
        takenPlaces((kind === 'note' ? board.scene : open).layers),
      ),
  });
  board.selection.set(['pad'], 'keyboard');

  board.interaction.run({ type: 'take_note' });

  const [note] = created(board);
  const [x, y] = [Number(valueIn(note?.props, 'x')), Number(valueIn(note?.props, 'y'))];
  const covers = Math.abs(x + 100) < 200 && Math.abs(y + 210) < 200;
  expect(covers).toBe(false);
});

it('BAR-01 AK1: with Enter on a pad should take a note off', () => {
  const board = setUp(pad());
  board.selection.focus = 'pad';

  board.interaction.run({ type: 'open_focused' });

  expect(created(board)).toHaveLength(1);
});

it('NOT-09 AK4: with a closed pad should give nothing and move the pad instead', () => {
  const board = setUp(pad());
  board.settings.closedPads = new Set(['pad']);

  board.interaction.run({ type: 'take_note' });
  drag(board);

  expect(created(board)).toEqual([]);
});

it('with a board that may only be read should give nothing', () => {
  const board = setUp(pad());
  board.settings.readOnly = true;

  drag(board);

  expect(board.intents.filter(({ type }) => type === 'commit')).toEqual([]);
});

it('with a pad should be a little higher than its notes, so that people see its thickness', () => {
  const { props } = testObject('pad', 'pad', { x: -300, y: 0 });
  const { format, scale } = props;

  const own = kinds.pad.size(props);
  const note = kinds.note.size({ ...testObject('n', 'note').props, format, scale });

  expect(own.width).toBe(note.width);
  expect(own.height).toBe(Number(note.height) + 8);
});

it.each([
  ['a pad', {}, [], 'pad'],
  ['a locked one that is selected', { locked: true }, ['pad'], 'pad'],
  ['a selected one, which a drag would move,', {}, ['pad'], null],
] as const)(
  'NOT-09 AK1: with the pointer on %s should offer a note only if there is one to take',
  (...[, props, selected, offered]) => {
    const board = setUp(pad(props));
    board.selection.set(selected, 'pointer');

    board.send('pointermove', onPad.x, onPad.y);

    expect(board.interaction.padBelow).toBe(offered);
  },
);

it('NOT-09 AK4: with the pointer on a closed pad should offer nothing', () => {
  const board = setUp(pad());
  board.settings.closedPads = new Set(['pad']);

  board.send('pointermove', onPad.x, onPad.y);

  expect(board.interaction.padBelow).toBeNull();
});
