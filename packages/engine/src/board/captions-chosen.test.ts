import { captionField } from '@zukumi/model';
import { expect, it } from 'vitest';
import { CAPTION_GAP } from '../connectors/captions.ts';
import type { Command } from '../contract.ts';
import { grow } from '../geometry.ts';
import { looseObject, richText, testObject } from '../test-support.ts';
import { marksOf } from './marks.ts';
import { setUp } from './test-support.ts';
import {
  first,
  second,
  type Texts,
  line,
  setUpLine,
  type Board,
  click,
  drag,
  saved,
  placeAfter,
  run,
  nudge,
  free,
  both,
  nudged,
  covered,
} from './test-support/captions.ts';

it('OBJ-04 AK20: with a click on a text should choose it', () => {
  const board = setUpLine(line(both));

  click(board, 800, 400);

  expect(board.interaction.chosenCaption).toBe(captionField(first));
});

it.each([
  [
    'a click on it',
    (board: Board) => {
      click(board, 800, 400);
    },
    first,
  ],
  [
    'the command in the menu',
    (board: Board) => {
      run(board, { type: 'choose_caption' });
    },
    second,
  ],
])('OBJ-04 AK20: with %s should put a frame around this text only', (...[, choose, expected]) => {
  const board = setUpLine(line(both));

  choose(board);

  const entry = board.scene.get('c');
  if (entry === undefined) throw new Error('There is no connector');
  const { box } =
    board.scene.captionsOf(entry).find(({ field }) => field === captionField(expected)) ?? {};
  const frames = marksOf({
    ...{ selection: [], focus: null, target: null, dock: null, line: null, scalable: null },
    ...{ connectionPoints: [], people: [], theme: 'light', zoom: 1, chosenGrip: null },
    resizable: entry,
    chosenCaption: board.interaction.chosenCaption,
    entryOf: (id) => board.scene.get(id) ?? null,
    surroundingsOf: (each) => board.scene.surroundingsOf(each),
  }).filter(({ type }) => type === 'frame');
  expect(frames).toMatchObject([
    { color: 'selection', rect: box === undefined ? undefined : grow(box, CAPTION_GAP) },
  ]);
});

it('OBJ-04 AK20: with a click on the line should choose none', () => {
  const board = setUpLine(line(both));
  click(board, 800, 400);

  click(board, 700, 400);

  expect(board.interaction.chosenCaption).toBeNull();
});

it.each([
  [1, second],
  [2, first],
  [3, second],
])('OBJ-04 AK20: with the command %i times should go along the line', (times, expected) => {
  const board = setUpLine(line(both));

  run(board, ...Array<Command>(times).fill({ type: 'choose_caption' }));

  expect(board.interaction.chosenCaption).toBe(captionField(expected));
});

it('OBJ-04 AK20: with Escape should first give up the text and keep the connector', () => {
  const board = setUpLine(line(both));
  run(board, { type: 'choose_caption' });

  run(board, { type: 'cancel' });

  expect(board.interaction.chosenCaption).toBeNull();
  expect(board.selection.ids).toEqual(['c']);
});

it.each([
  ['along the line', { at: 0.5 }, nudge(10, 0), { at: 0.525, offset: 0 }],
  ['off the line', { at: 0.5 }, nudge(0, 1), { at: 0.5, offset: 6 }],
  ['further away', { at: 0.5, offset: -10 }, nudge(0, -10), { at: 0.5, offset: -20 }],
  ['no further than allowed', { at: 0.5, offset: -20 }, nudge(0, -10), { at: 0.5, offset: -24 }],
  ['back from beyond', { at: 0.5, offset: -200 }, nudge(0, 10), { at: 0.5, offset: -14 }],
  ['back onto the line', { at: 0.5, offset: 12 }, nudge(0, -10), { at: 0.5, offset: 0 }],
  ['beyond the end', { at: 0.999 }, nudge(10, 0), { at: 1, offset: 0 }],
])('OBJ-04 AK20: with arrow keys should move it %s', (...[, place, command, expected]) => {
  expect(nudged(place, command)).toEqual(expected);
});

it.each([
  ['down', nudge(0, 10), { at: 0.475, offset: 0 }],
  ['to the right', nudge(1, 0), { at: 0.5, offset: 6 }],
])(
  'OBJ-04 AK20: with a line leading up should still move it %s with this key',
  (...[, command, expected]) => {
    const ends = { start: free(0, 400), end: free(0, 0) };

    expect(nudged({ at: 0.5 }, command, ends)).toEqual(expected);
  },
);

it('OBJ-04 AK20: with Delete should only remove the chosen text', () => {
  const board = setUpLine(line({ [first]: ['Yes', {}] }));

  run(board, { type: 'choose_caption' }, { type: 'delete' });

  expect(saved(board)).toEqual([
    { op: 'set', object: 'c', props: { [`captions/${first}`]: null } },
  ]);
  expect(board.selection.ids).toEqual(['c']);
});

it('OBJ-04 AK20: with the chosen text removed by somebody else should keep the connector', () => {
  const board = setUpLine(line({ [first]: ['Yes', {}] }));
  run(board, { type: 'choose_caption' });
  board.document.put(line());
  board.scene.refresh(['c']);

  run(board, { type: 'delete' });

  expect(board.intents).toEqual([]);
  expect(board.selection.ids).toEqual(['c']);
});

it('OBJ-04 AK20: with the text every connector has should empty it and put it back in the middle', () => {
  const props = { ...line().props, textPlace: { at: 0.2, offset: 0 } };
  const object = looseObject('c', 'connector', props, 'Maybe');
  const board = setUpLine(object);

  run(board, { type: 'choose_caption' }, { type: 'delete' });

  expect(board.intents).toMatchObject([
    {
      operations: [{ op: 'set', props: { textPlace: { at: 0.5, offset: 0 } } }],
      texts: [{ object: 'c', field: 'text', content: richText('') }],
    },
  ]);
});

it('OBJ-04 AK15: with several texts should leave each on the part it stands on', () => {
  const texts: Texts = {
    [first]: ['Yes', { at: 0.1, offset: 8 }],
    [second]: ['No', { at: 0.9 }],
  };
  // 1000 long, and the note covers 200 of it in the middle.
  const onLine = (x: number) => ({ object: null, anchor: null, x, y: 100 });
  const ends = { start: onLine(-500), end: onLine(500) };
  const object = looseObject('c', 'connector', line(texts, ends).props, 'Maybe');
  const note = testObject('n', 'note', { x: -100, y: -200, order: 'c00000' });
  const board = setUp(note, {
    ...object,
    texts: { ...line(texts).texts, ...object.texts },
  });
  board.send('pointerdown', 500, 200);
  board.send('pointermove', 510, 210);
  board.send('pointermove', 500, 400);

  board.send('pointerup', 500, 400);

  const [intent] = board.intents.filter(({ type }) => type === 'commit');
  expect(intent).toMatchObject({
    operations: [
      { object: 'n' },
      {
        object: 'c',
        props: {
          // A tenth of the whole way is a quarter of what is left of it before the note.
          [`captions/${first}`]: { at: 0.25, offset: 8 },
          [`captions/${second}`]: null,
          textPlace: { at: 0.5, offset: 0 },
        },
      },
      { op: 'create', props: { [`captions/${second}`]: { at: 0.75, offset: 0 } } },
    ],
    texts: [{ object: 'new-1', field: captionField(second), content: richText('No') }],
  });
});

it.each<[string, Texts]>([
  ['at a place of its own', {}],
  ['where the upper one has one as well', { [second]: ['No', { at: 0.25 }] }],
])('OBJ-04 AK19: with a text of the lower one %s should move that text', (...[, upper]) => {
  const board = covered({ [first]: ['Yes', { at: 0.25 }] }, upper);

  drag(board, 600, [700, 400]);

  expect(saved(board)).toMatchObject([{ op: 'set', object: 'c' }]);
  expect(placeAfter(board)).toMatchObject({ at: 0.5 });
});

it('OBJ-04 AK20: with a click on a text of the upper one should choose that one with its text', () => {
  const board = covered({}, { [second]: ['No', { at: 0.75 }] });

  click(board, 800, 400);

  expect(board.selection.ids).toEqual(['d']);
  expect(board.interaction.chosenCaption).toBe(captionField(second));
});
