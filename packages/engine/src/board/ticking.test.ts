import type { BoardObject, ObjectKind, RichText } from '@zukumi/model';
import { expect, it } from 'vitest';
import { plainParagraph } from '../text/index.ts';
import { testMeasure, testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';

/** One item that is open and one that is done, with short texts at the left. */
const list: RichText = {
  type: 'doc',
  content: ([false, true] as const).map((checked) => ({
    type: 'paragraph',
    attrs: { list: 'check', level: 0, checked },
    content: [{ type: 'text', text: 'Holz' }],
  })),
};

function withList(kind: ObjectKind, props: object = {}): BoardObject {
  const object = testObject('l', kind, props);
  const text = object.texts['text'];
  if (text === undefined) throw new Error('This kind has no text');
  return { ...object, texts: { ...object.texts, text: { ...text, content: list } } };
}

/** A text that begins at 200, -200 on the board, which is 700, 100 on the screen. */
const textList = (props: object = {}): BoardObject =>
  withList('text', { x: 200, y: -200, fontSize: 20, ...props });

function setUpTexts(...objects: BoardObject[]) {
  const board = setUp(...objects);
  board.scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  for (const entry of board.scene.layers) board.scene.layOut(entry);
  return board;
}

type Board = ReturnType<typeof setUp>;

function press({ send }: Board, x: number, y: number, event: Partial<PointerEvent> = {}): void {
  send('pointerdown', x, y, event);
  send('pointerup', x, y, event);
}

const BOX = [708, 112] as const;

it.each([
  ['the open item', 112, 0, true],
  ['the item that is done', 138, 1, false],
])('OBJ-01 AK3: with a click on the box of %s should say what it shall be', (_, y, ...item) => {
  const board = setUpTexts(textList());

  press(board, 708, y);

  const [paragraph, checked] = item;
  expect(board.intents).toEqual([
    { type: 'check', object: 'l', field: 'text', paragraph, checked },
  ]);
  expect(board.selection.ids).toEqual([]);
});

it('with a page in place of the characters should have no box any more', () => {
  const board = setUpTexts(textList({ readAs: 'markdown' }));
  const parts = [{ type: 'words', level: 0, paragraphs: [plainParagraph('Holz')] } as const];
  press(board, 728, 132);

  const readingOf = () => ({ parts });
  board.scene.setCaptionTools({ language: 'en', personName: () => null, readingOf });
  board.scene.refreshCaptions(['l']);
  press(board, 728, 132);

  expect(board.intents.filter(({ type }) => type === 'check')).toHaveLength(1);
});

it('OBJ-01 AK3: with a click on the words should select the object as always', () => {
  const board = setUpTexts(textList());

  press(board, 735, 112);

  expect(board.intents).toEqual([]);
  expect(board.selection.ids).toEqual(['l']);
});

it.each([
  ['is drawn already', true],
  ['is not drawn yet', false],
])(
  'OBJ-01 AK3: with a line added ahead during the click that %s should tick nothing',
  (...[, isDrawn]) => {
    const board = setUpTexts(textList());
    const longer = textList();
    const text = longer.texts['text'];
    if (text === undefined) throw new Error('This kind has no text');
    const content = { ...list, content: [...list.content.slice(0, 1), ...list.content] };

    board.send('pointerdown', 708, 138);
    board.document.put({ ...longer, texts: { text: { ...text, content } } });
    board.scene.refresh(['l']);
    const entry = board.scene.get('l');
    if (isDrawn && entry !== undefined) board.scene.layOut(entry);
    board.send('pointerup', 708, 138);

    expect(board.intents).toEqual([]);
  },
);

it('OBJ-01 AK3: with the mouse dragged from the box should not take the object along', () => {
  const board = setUpTexts(textList());

  board.send('pointerdown', ...BOX);
  board.send('pointermove', 760, 200);
  board.send('pointerup', 760, 200);

  expect(board.intents).toEqual([]);
  expect(board.selection.ids).toEqual([]);
});

it('OBJ-01 AK3: with a finger dragged from the box should move the view', () => {
  const board = setUpTexts(textList());
  const finger = { pointerType: 'touch' } as const;

  board.send('pointerdown', ...BOX, finger);
  board.send('pointermove', 760, 200, finger);
  board.send('pointermove', 770, 210, finger);

  expect(board.viewport.camera.view.center).not.toEqual({ x: 0, y: 0 });
  expect(board.intents).toEqual([]);
});

it('OBJ-01 AK3: with Shift held should add the object to the selection instead', () => {
  const board = setUpTexts(textList());
  board.selection.set(['a'], 'pointer');

  press(board, ...BOX, { shiftKey: true });

  expect(board.selection.ids).toEqual(['a', 'l']);
  expect(board.intents).toEqual([]);
});

it.each([
  ['a locked object', { locked: true }, false],
  ['a protected object', { protected: true }, false],
  ['no right to edit', {}, true],
])('OBJ-01 AK3: with %s should tick nothing', (...[, props, readOnly]) => {
  const board = setUpTexts(textList(props));
  board.settings.readOnly = readOnly;

  press(board, ...BOX);

  expect(board.intents.filter(({ type }) => type === 'check')).toEqual([]);
});

it('OBJ-01 AK3: with letters too small to read should select the object', () => {
  const board = setUpTexts(textList());
  board.viewport.camera.zoom(0.2, { x: 700, y: 100 });

  press(board, 701.6, 102.4);

  expect(board.intents).toEqual([]);
  expect(board.selection.ids).toEqual(['l']);
});

it('OBJ-01 AK3: with a note turned and larger should still find its box', () => {
  const note = withList('note', { x: 200, y: -200, scale: 2, rotation: 90 });
  const board = setUpTexts(note);
  const entry = board.scene.get('l');
  const letter = { paragraph: 0, start: 0, end: 1 };
  const [place] = entry === undefined ? [] : board.scene.placesOf(entry, 'text', letter);
  if (entry === undefined || place === undefined) throw new Error('The note is not laid out');
  // Just in front of the first letter, in the coordinates of the note.
  const [a, b, c, d, e, f] = entry.matrix;
  const [x, y] = [place.x - 8, place.y + place.height / 2];

  press(board, a * x + c * y + e + 500, b * x + d * y + f + 300);

  expect(board.intents).toMatchObject([{ type: 'check', paragraph: 0, checked: true }]);
});

it('OBJ-01 AK3: with the pointer over a box should show that it can be pressed', () => {
  const board = setUpTexts(textList());

  board.send('pointermove', ...BOX);

  expect(board.cursor()).toBe('pointer');
});
