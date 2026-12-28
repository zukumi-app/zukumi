import { captionField, mostCaptions } from '@zukumi/model';
import { expect, it } from 'vitest';
import {
  idOf,
  first,
  second,
  type Texts,
  line,
  setUpLine,
  click,
  drag,
  written,
  saved,
  placeAfter,
  run,
  yes,
  free,
  edgesOf,
} from './test-support/captions.ts';
import { range } from '../range.ts';

it('OBJ-04 AK18: with a double click on the line should open a new text at this place', () => {
  const board = setUpLine();

  click(board, 600, 400, 2);

  const [intent] = written(board);
  expect(intent).toMatchObject({ draft: true, field: 'caption/new-1' });
  expect(intent?.object.props).toMatchObject({ 'captions/new-1': { at: 0.25, offset: 0 } });
  expect(saved(board)).toEqual([]);
});

it('OBJ-04 AK18: with a double click on a text should open this one', () => {
  const board = setUpLine(line({ [first]: ['Yes', { at: 0.25 }] }));

  click(board, 600, 404, 2);

  expect(written(board)).toMatchObject([{ draft: false, field: captionField(first) }]);
});

it.each<[string, Texts, number]>([
  ['none', {}, 0.5],
  ['one in the middle', { [first]: ['Yes', {}] }, 0.25],
  ['two', { [first]: ['Yes', { at: 0.25 }], [second]: ['No', { at: 0.4 }] }, 0.7],
])(
  'OBJ-04 AK18: with the command and %s there already should use the widest gap',
  (...[, texts, at]) => {
    const board = setUpLine(line(texts));

    run(board, { type: 'add_caption' });

    expect(written(board)[0]?.object.props).toMatchObject({
      'captions/new-1': { at, offset: 0 },
    });
  },
);

it('OBJ-04 AK18: with as many texts as possible should not open another one', () => {
  const texts = range(mostCaptions).map((index): [string, Texts[string]] => [
    idOf(index),
    ['Yes', {}],
  ]);
  const board = setUpLine(line(Object.fromEntries(texts)));

  run(board, { type: 'add_caption' });

  expect(written(board)).toEqual([]);
});

it.each<[string, Texts, object]>([
  ['no text', {}, { draft: true, field: 'caption/new-1' }],
  [
    'several texts',
    { [first]: ['No', { at: 0.8 }], [second]: ['Yes', { at: 0.2 }] },
    { draft: false, field: captionField(second) },
  ],
])(
  'OBJ-04 AK18: with Enter on a connector with %s should open the first one',
  (...[, texts, expected]) => {
    const board = setUpLine(line(texts));
    board.selection.set(['c'], 'keyboard');
    board.selection.focus = 'c';

    run(board, { type: 'open_focused' });

    expect(written(board)).toMatchObject([expected]);
  },
);

it('OBJ-04 AK18: with Enter on a connector without a text should add one in the middle', () => {
  const board = setUpLine(line());
  board.selection.set(['c'], 'keyboard');
  board.selection.focus = 'c';

  run(board, { type: 'open_focused' });

  expect(written(board)[0]?.object.props).toMatchObject({
    'captions/new-1': { at: 0.5, offset: 0 },
  });
});

it('OBJ-04 AK18: with Enter and a later text chosen should open that one, not the first', () => {
  const board = setUpLine(line({ [first]: ['No', { at: 0.75 }], [second]: ['Yes', { at: 0.25 }] }));
  click(board, 800, 400);
  board.selection.focus = 'c';

  run(board, { type: 'open_focused' });

  expect(written(board)).toMatchObject([{ draft: false, field: captionField(first) }]);
});

it('OBJ-04 AK18: with a locked connector should open nothing', () => {
  const board = setUpLine(line({}, { locked: true }));

  run(board, { type: 'add_caption' });

  expect(written(board)).toEqual([]);
});

it('OBJ-04 AK19: with a drag along the line should move its point', () => {
  const board = setUpLine(line(yes));

  drag(board, 600, [700, 405]);

  expect(placeAfter(board)).toEqual({ at: 0.5, offset: 0 });
});

it('OBJ-04 AK19: with a drag away from the line should keep the point', () => {
  const board = setUpLine(line(yes));

  drag(board, 600, [600, 360]);

  // 40 from the line to the middle of the text, less half of its height of 21.
  expect(placeAfter(board)).toEqual({ at: 0.25, offset: -29.5 });
});

it.each([
  ['alone should put it onto the line', {}, 0],
  ['with Ctrl held should keep it beside the line', { ctrlKey: true }, 6],
])('OBJ-04 AK19: with a drag close to the line %s', (...[, keys, offset]) => {
  const board = setUpLine(line(yes));
  board.send('pointerdown', 600, 400);

  board.send('pointermove', 620, 404, keys);
  board.send('pointermove', 640, 408, keys);
  board.send('pointerup', 640, 408, keys);

  expect(placeAfter(board)).toEqual({ at: 0.35, offset });
});

it('OBJ-04 AK19: with a connector not selected before should select it and move the text', () => {
  const board = setUpLine(line(yes), false);

  drag(board, 600, [700, 400]);

  expect(board.selection.ids).toEqual(['c']);
  expect(placeAfter(board)).toEqual({ at: 0.5, offset: 0 });
});

it('OBJ-04 AK19, ZFL-07 AK2: with Ctrl held from the start should move the text, not the connector', () => {
  const board = setUpLine(line(yes), false);

  drag(board, 600, [640, 408], { ctrlKey: true });

  expect(board.selection.ids).toEqual(['c']);
  expect(placeAfter(board)).toEqual({ at: 0.35, offset: 6 });
});

it('OBJ-04 AK19: with a drag given up should leave everything as it was', () => {
  const board = setUpLine(line(yes));
  board.send('pointerdown', 600, 400);
  board.send('pointermove', 700, 400);

  board.interaction.abort();

  expect(saved(board)).toEqual([]);
  expect(board.scene.get('c')?.object.props).toMatchObject({
    [`captions/${first}`]: { at: 0.25 },
  });
});

it('OBJ-04 AK19: with a finger on a connector not selected yet should move the view', () => {
  const board = setUpLine(line(yes), false);

  drag(board, 600, [700, 400], { pointerType: 'touch' });

  expect(saved(board)).toEqual([]);
});

it('OBJ-04 AK19: with a locked connector should not move its text', () => {
  const board = setUpLine(line(yes, { locked: true }));

  drag(board, 600, [700, 400]);

  expect(saved(board)).toEqual([]);
});

it.each([
  // Down from the start, so that beside the line is on its left.
  ['its end moved', { end: free(0, 500) }, { x: 0, y: 150 }, { right: -20, y: 400 }],
  [
    'another path',
    { route: 'elbow', end: free(400, 500) },
    // Down and then to the right, with the second text below.
    { x: 0, y: 199 },
    { x: 201, top: 520 },
  ],
] as const)(
  'OBJ-04 AK19: with %s should keep the share and the distance of each text',
  (...[, change, onLine, beside]) => {
    const texts: Texts = {
      [first]: ['Yes', { at: 0.125 }],
      [second]: ['No', { at: 0.75, offset: 20 }],
    };
    const board = setUpLine(line(texts));

    board.document.put(line(texts, change));
    board.scene.refresh(['c']);
    board.scene.route(Infinity);

    const entry = board.scene.get('c');
    const [one, other] = entry === undefined ? [] : board.scene.captionsOf(entry);
    if (one === undefined || other === undefined) throw new Error('A text is missing');
    expect([one, other]).toMatchObject([
      { at: 0.125, offset: 0 },
      { at: 0.75, offset: 20 },
    ]);
    expect(edgesOf(one.box)).toMatchObject(onLine);
    expect(edgesOf(other.box)).toMatchObject(beside);
  },
);
