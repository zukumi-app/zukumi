import {
  captionField,
  emptyTextField,
  mostCaptions,
  type BoardObject,
  type CaptionPlace,
  type ConnectorProps,
  type Operation,
  type Rect,
} from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { CAPTION_GAP } from '../connectors/captions.ts';
import type { Command, Intent } from '../contract.ts';
import { centerOf, grow } from '../geometry.ts';
import { richText, testMeasure, testObject } from '../test-support.ts';
import { marksOf } from './marks.ts';
import { connectorLook, setUp } from './test-support.ts';

const idOf = (number: number): string =>
  `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const [first, second] = [idOf(1), idOf(2)];

type Texts = Readonly<Record<string, readonly [text: string, place: Partial<CaptionPlace>]>>;

/** From 0 to 400 on the board on the level of 100. That is from 500 to 900 at 400 on the screen. */
function line(texts: Texts = {}, props: Partial<ConnectorProps> = {}): BoardObject {
  const free = (x: number) => ({ object: null, anchor: null, x, y: 100 });
  const entries = Object.entries(texts).map(([id, [, place]]) => [
    `captions/${id}`,
    { at: 0.5, offset: 0, ...place },
  ]);
  const look = { ...connectorLook, route: 'straight', start: free(0), end: free(400) } as const;
  const object = testObject('c', 'connector', {
    ...look,
    order: 'b00000',
    ...Object.fromEntries(entries),
    ...props,
  } as object);
  const fields: BoardObject['texts'] = Object.fromEntries(
    Object.entries(texts).map(([id, [text]]) => [
      captionField(id),
      { ...emptyTextField('c'), content: richText(text) },
    ]),
  );
  return { ...object, texts: { ...object.texts, ...fields } };
}

function setUpLine(object = line(), isSelected = true) {
  // The usual note would lie on the line.
  const board = setUp(testObject('a', 'note', { x: -400, y: -250 }), object);
  board.scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  for (const entry of board.scene.layers) board.scene.layOut(entry);
  if (isSelected) board.selection.set(['c'], 'pointer');
  return board;
}
type Board = ReturnType<typeof setUpLine>;

function click({ send }: Board, x: number, y: number, times = 1): void {
  for (let press = 0; press < times; press += 1) {
    send('pointerdown', x, y);
    send('pointerup', x, y);
  }
}

function drag({ send }: Board, from: number, [x, y]: readonly [number, number], keys = {}): void {
  send('pointerdown', from, 400, keys);
  send('pointermove', from + 10, 400, keys);
  send('pointermove', x, y, keys);
  send('pointerup', x, y, keys);
}

const written = ({ intents }: Board): Extract<Intent, { type: 'write' }>[] =>
  intents.filter((intent) => intent.type === 'write');
const saved = ({ intents }: Board): Operation[] =>
  intents.flatMap((intent) => (intent.type === 'commit' ? intent.operations : []));
/** Where the only change has put a text. */
const placeAfter = (board: Board, id = first): unknown => {
  const [change, ...others] = saved(board);
  if (change?.op !== 'set' || others.length > 0) throw new Error('There is not exactly one change');
  return change.props[`captions/${id}`];
};
const run = ({ interaction }: Board, ...commands: Command[]): void => {
  for (const command of commands) interaction.run(command);
};
const nudge = (dx: number, dy: number): Command => ({ type: 'nudge', dx, dy });

describe('adding a text', () => {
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

  it.each([
    ['none', {}, 0.5],
    ['one in the middle', { [first]: ['Yes', {}] }, 0.25],
    ['two', { [first]: ['Yes', { at: 0.25 }], [second]: ['No', { at: 0.4 }] }, 0.7],
  ] as [string, Texts, number][])(
    'OBJ-04 AK18: with the command and %s there already should use the widest gap',
    (_, texts, at) => {
      const board = setUpLine(line(texts));

      run(board, { type: 'add_caption' });

      expect(written(board)[0]?.object.props).toMatchObject({
        'captions/new-1': { at, offset: 0 },
      });
    },
  );

  it('OBJ-04 AK18: with as many texts as possible should not open another one', () => {
    const texts = Array.from({ length: mostCaptions }, (_, index) => [idOf(index), ['Yes', {}]]);
    const board = setUpLine(line(Object.fromEntries(texts) as Texts));

    run(board, { type: 'add_caption' });

    expect(written(board)).toEqual([]);
  });

  it.each([
    ['no text', {}, { draft: true, field: 'caption/new-1' }],
    [
      'several texts',
      { [first]: ['No', { at: 0.8 }], [second]: ['Yes', { at: 0.2 }] },
      { draft: false, field: captionField(second) },
    ],
  ] as [string, Texts, object][])(
    'OBJ-04 AK18: with Enter on a connector with %s should open the first one',
    (_, texts, expected) => {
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
    const board = setUpLine(
      line({ [first]: ['No', { at: 0.75 }], [second]: ['Yes', { at: 0.25 }] }),
    );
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
});

describe('moving a text with the pointer', () => {
  const yes: Texts = { [first]: ['Yes', { at: 0.25 }] };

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
  ])('OBJ-04 AK19: with a drag close to the line %s', (_, keys, offset) => {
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
});

describe('a line that runs differently', () => {
  const free = (x: number, y: number) => ({ object: null, anchor: null, x, y });
  /** Its middle and two of its sides. */
  function edgesOf(box: Rect) {
    const { x, y } = centerOf(box);
    const edges = { x, y, top: box.y, right: box.x + box.width };
    return Object.fromEntries(Object.entries(edges).map(([name, at]) => [name, Math.round(at)]));
  }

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
    (_, change, onLine, beside) => {
      const texts: Texts = {
        [first]: ['Yes', { at: 0.125 }],
        [second]: ['No', { at: 0.75, offset: 20 }],
      };
      const board = setUpLine(line(texts));

      board.document.put(line(texts, change));
      board.scene.refresh(['c']);
      board.scene.route(Infinity);

      const entry = board.scene.get('c');
      const [yes, no] = entry === undefined ? [] : board.scene.captionsOf(entry);
      if (yes === undefined || no === undefined) throw new Error('A text is missing');
      expect([yes, no]).toMatchObject([
        { at: 0.125, offset: 0 },
        { at: 0.75, offset: 20 },
      ]);
      expect(edgesOf(yes.box)).toMatchObject(onLine);
      expect(edgesOf(no.box)).toMatchObject(beside);
    },
  );
});

describe('choosing a text', () => {
  const both: Texts = { [first]: ['Yes', { at: 0.75 }], [second]: ['No', { at: 0.25 }] };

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
  ])('OBJ-04 AK20: with %s should put a frame around this text only', (_, choose, expected) => {
    const board = setUpLine(line(both));

    choose(board);

    const entry = board.scene.get('c');
    if (entry === undefined) throw new Error('There is no connector');
    const { box } =
      board.scene.captionsOf(entry).find(({ field }) => field === captionField(expected)) ?? {};
    const frames = marksOf({
      ...{ selection: [], focus: null, target: null, dock: null, middle: null, scalable: null },
      ...{ connectionPoints: [], people: [], theme: 'light', zoom: 1, chosenEnd: null },
      resizable: entry,
      chosenCaption: board.interaction.chosenCaption,
      entryOf: (id) => board.scene.get(id) ?? null,
      sizesOf: (each) => board.scene.sizesOf(each),
    }).filter(({ type }) => type === 'frame');
    expect(frames).toMatchObject([{ color: 'selection', rect: box && grow(box, CAPTION_GAP) }]);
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
});

describe('moving a text with the keyboard', () => {
  function nudged(place: Partial<CaptionPlace>, command: Command, props = {}): unknown {
    const board = setUpLine(line({ [first]: ['Yes', place] }, props));
    run(board, { type: 'choose_caption' }, command);
    return placeAfter(board);
  }
  const free = (x: number, y: number) => ({ object: null, anchor: null, x, y });

  it.each([
    ['along the line', { at: 0.5 }, nudge(10, 0), { at: 0.525, offset: 0 }],
    ['off the line', { at: 0.5 }, nudge(0, 1), { at: 0.5, offset: 6 }],
    ['further away', { at: 0.5, offset: -20 }, nudge(0, -10), { at: 0.5, offset: -30 }],
    ['back onto the line', { at: 0.5, offset: 12 }, nudge(0, -10), { at: 0.5, offset: 0 }],
    ['beyond the end', { at: 0.999 }, nudge(10, 0), { at: 1, offset: 0 }],
  ])('OBJ-04 AK20: with arrow keys should move it %s', (_, place, command, expected) => {
    expect(nudged(place, command)).toEqual(expected);
  });

  it.each([
    ['down', nudge(0, 10), { at: 0.475, offset: 0 }],
    ['to the right', nudge(1, 0), { at: 0.5, offset: 6 }],
  ])(
    'OBJ-04 AK20: with a line leading up should still move it %s with this key',
    (_, command, expected) => {
      const ends = { start: free(0, 400), end: free(0, 0) };

      expect(nudged({ at: 0.5 }, command, ends)).toEqual(expected);
    },
  );
});

describe('removing a text', () => {
  it('OBJ-04 AK20: with Delete should only remove the chosen text', () => {
    const board = setUpLine(line({ [first]: ['Yes', {}] }));

    run(board, { type: 'choose_caption' }, { type: 'delete' });

    expect(saved(board)).toEqual([
      { op: 'set', object: 'c', props: { [`captions/${first}`]: null } },
    ]);
    expect(board.selection.ids).toEqual(['c']);
  });

  it('OBJ-04 AK20: with the text every connector has should empty it and put it back in the middle', () => {
    const object = testObject(
      'c',
      'connector',
      { ...line().props, textPlace: { at: 0.2, offset: 0 } } as object,
      'Maybe',
    );
    const board = setUpLine(object);

    run(board, { type: 'choose_caption' }, { type: 'delete' });

    expect(board.intents).toMatchObject([
      {
        operations: [{ op: 'set', props: { textPlace: { at: 0.5, offset: 0 } } }],
        texts: [{ object: 'c', field: 'text', content: richText('') }],
      },
    ]);
  });
});

describe('a connector cut in two', () => {
  it('OBJ-04 AK15: with several texts should leave each on the part it stands on', () => {
    const texts: Texts = {
      [first]: ['Yes', { at: 0.1, offset: 8 }],
      [second]: ['No', { at: 0.9 }],
    };
    // 1000 long, and the note covers 200 of it in the middle.
    const free = (x: number) => ({ object: null, anchor: null, x, y: 100 });
    const ends = { start: free(-500), end: free(500) };
    const object = testObject('c', 'connector', { ...line(texts, ends).props } as object, 'Maybe');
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
});

describe('texts of connectors on the same line', () => {
  /** "c" lies below "d", and is selected. */
  function covered(lower: Texts, upper: Texts): Board {
    const top = line(upper, { order: 'c00000' });
    const board = setUp(line(lower), { ...top, id: 'd' });
    board.scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
    for (const entry of board.scene.layers) board.scene.layOut(entry);
    board.selection.set(['c'], 'pointer');
    return board;
  }

  it.each([
    ['at a place of its own', {}],
    ['where the upper one has one as well', { [second]: ['No', { at: 0.25 }] }],
  ] as [string, Texts][])(
    'OBJ-04 AK19: with a text of the lower one %s should move that text',
    (_, upper) => {
      const board = covered({ [first]: ['Yes', { at: 0.25 }] }, upper);

      drag(board, 600, [700, 400]);

      expect(saved(board)).toMatchObject([{ op: 'set', object: 'c' }]);
      expect(placeAfter(board)).toMatchObject({ at: 0.5 });
    },
  );

  it('OBJ-04 AK20: with a click on a text of the upper one should choose that one with its text', () => {
    const board = covered({}, { [second]: ['No', { at: 0.75 }] });

    click(board, 800, 400);

    expect(board.selection.ids).toEqual(['d']);
    expect(board.interaction.chosenCaption).toBe(captionField(second));
  });
});
