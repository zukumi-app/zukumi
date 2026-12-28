import {
  type Id,
  cellField,
  columnsOf,
  emptyTextField,
  rowsOf,
  type BoardObject,
  type KanbanProps,
  type TableProps,
} from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { richText, testMeasure, testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';

/** As the server gives them. Others do not count as entries. */
const ids = {
  r1: '00000000-0000-4000-8000-000000000001',
  r2: '00000000-0000-4000-8000-000000000002',
  r3: '00000000-0000-4000-8000-000000000003',
  c1: '00000000-0000-4000-8000-000000000004',
  c2: '00000000-0000-4000-8000-000000000005',
  c3: '00000000-0000-4000-8000-000000000006',
};

const rank = (at: number) => `V0000${String(at)}`;
const row = (at: number, height = 60) => ({ rank: rank(at), height });
const column = (at: number, width = 100) => ({ rank: rank(at), width });

const written = (text: string) => ({ ...emptyTextField('t'), content: richText(text) });
/** Every character of the font for tests is half as wide as it is high. */
const widthFor = (text: string): number => text.length * 8;

/** From 0, 100 to 300, 280 on the screen. */
function table(props: Partial<TableProps> = {}, texts: Record<string, string> = {}): BoardObject {
  const object = testObject('t', 'table', {
    ...{ x: -500, y: -200 },
    ...{ [`rows/${ids.r1}`]: row(1), [`rows/${ids.r2}`]: row(2), [`rows/${ids.r3}`]: row(3) },
    ...{
      [`columns/${ids.c1}`]: column(1),
      [`columns/${ids.c2}`]: column(2),
      [`columns/${ids.c3}`]: column(3),
    },
    ...props,
  });
  const fields: BoardObject['texts'] = Object.fromEntries(
    Object.entries(texts).map(([field, text]) => [field, written(text)]),
  );
  return { ...object, texts: fields };
}

/** Its columns from 6, 150 to 558, 398 on the screen. */
function kanban(props: Partial<KanbanProps> = {}): BoardObject {
  return testObject('k', 'kanban', {
    ...{ x: -500, y: -200, height: 300 },
    [`columns/${ids.c1}`]: { rank: rank(1), width: 264 },
    [`columns/${ids.c2}`]: { rank: rank(2), width: 264 },
    ...props,
  });
}

function board(object: BoardObject, ...others: BoardObject[]) {
  const tools = setUp(object, ...others);
  tools.scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  tools.selection.set([object.id], 'pointer');
  const drag = (from: readonly [number, number], to: readonly [number, number]): void => {
    tools.send('pointerdown', ...from);
    tools.send('pointermove', ...to);
    tools.send('pointerup', ...to);
  };
  const click = (x: number, y: number): void => {
    tools.send('pointerdown', x, y);
    tools.send('pointerup', x, y);
  };
  const doubleClick = (x: number, y: number): void => {
    click(x, y);
    click(x, y);
  };
  return { ...tools, drag, doubleClick };
}

function orderOf(object: BoardObject | undefined): Record<'rows' | 'columns', Id[] | undefined> {
  if (object?.kind !== 'table') throw new Error('This is a table');
  const { props } = object;
  const [rows, columns] = [rowsOf(props), columnsOf(props)].map((all) => all.map(({ id }) => id));
  return { rows, columns };
}

const saved = (props: object) => [{ type: 'commit', operations: [{ op: 'set', props }] }];

it.each([
  ['a column', [100, 250], [140, 250], { [`columns/${ids.c1}`]: column(1, 140) }],
  ['the last column', [300, 130], [280, 130], { [`columns/${ids.c3}`]: column(3, 80) }],
  ['a row', [150, 220], [150, 250], { [`rows/${ids.r2}`]: row(2, 90) }],
  ['the last row', [150, 280], [150, 300], { [`rows/${ids.r3}`]: row(3, 80) }],
] as const)(
  'OBJ-08 AK5: with the line behind %s dragged should save one step',
  (...[, from, to, props]) => {
    const { intents, drag } = board(table());

    drag(from, to);

    expect(intents).toMatchObject(saved(props));
  },
);

it('OBJ-08 AK5: with the line still held should show the new width and save nothing', () => {
  const { scene, intents, send } = board(table());
  send('pointerdown', 100, 250);

  send('pointermove', 160, 250);

  expect(scene.get('t')?.box.width).toBe(360);
  expect(intents).toEqual([]);
});

it('OBJ-08 AK5: with the drag cancelled should leave no trace', () => {
  const { interaction, scene, intents, send } = board(table());
  send('pointerdown', 100, 250);
  send('pointermove', 160, 250);

  interaction.abort();

  expect(scene.get('t')?.box.width).toBe(300);
  expect(intents).toEqual([]);
});

it('OBJ-08 AK5: with a line dragged beyond the one before should keep the least size', () => {
  const { intents, drag } = board(table());

  drag([100, 250], [10, 250]);

  expect(intents).toMatchObject(saved({ [`columns/${ids.c1}`]: column(1, 48) }));
});

it('OBJ-08 AK5: with the line below an empty row dragged beyond the one above should keep the least height', () => {
  const { scene, intents, send } = board(table());
  send('pointerdown', 150, 220);

  send('pointermove', 150, 110);
  const shown = scene.get('t')?.box.height;
  send('pointerup', 150, 110);

  expect(shown).toBe(60 + 32 + 60);
  expect(intents).toMatchObject(saved({ [`rows/${ids.r2}`]: row(2, 32) }));
});

it('OBJ-08 AK5: with the line below a row dragged into its text should stay as high as the text', () => {
  const text = Array.from({ length: 6 }, () => 'word').join('\n');
  const { scene, send } = board(table({}, { [cellField(ids.r1, ids.c1)]: text }));
  const before = scene.get('t')?.box.height ?? 0;
  const height = before - 120;
  send('pointerdown', 150, 100 + height);

  send('pointermove', 150, 110);

  expect(height).toBeGreaterThan(60);
  expect(scene.get('t')?.box.height).toBe(before);
});

it('OBJ-08 AK5: with a row higher than chosen because of its text should go on from what is shown', () => {
  const text = Array.from({ length: 6 }, () => 'word').join('\n');
  const { scene, intents, drag } = board(table({}, { [cellField(ids.r1, ids.c1)]: text }));
  const height = (scene.get('t')?.box.height ?? 0) - 120;

  drag([150, 100 + height], [150, 110 + height]);

  expect(height).toBeGreaterThan(60);
  expect(intents).toMatchObject(saved({ [`rows/${ids.r1}`]: row(1, height + 10) }));
});

it('OBJ-08 AK5: with a hand that trembles while clicking should change nothing', () => {
  const { intents, drag } = board(table());

  drag([100, 250], [102, 251]);

  expect(intents).toEqual([]);
});

it('OBJ-08 AK5: with a press in the middle of a cell should move the table as before', () => {
  const { intents, drag } = board(table());

  drag([150, 250], [190, 250]);

  expect(intents).toMatchObject([{ operations: [{ props: { x: -460, y: -200 } }] }]);
});

it('OBJ-08 AK5: with a line below the pointer should show which way it goes', () => {
  const { send, cursor } = board(table());

  const cursors = [
    [100, 250],
    [150, 220],
    [50, 100],
    [150, 250],
  ].map(([x = 0, y = 0]) => {
    send('pointermove', x, y);
    return cursor();
  });

  expect(cursors).toEqual(['ew-resize', 'ns-resize', 'grab', 'default']);
});

describe('a double click on a line', () => {
  it('OBJ-08 AK5: with texts of several lengths should make the column as wide as the longest', () => {
    const texts = {
      [cellField(ids.r1, ids.c1)]: 'abc',
      [cellField(ids.r2, ids.c1)]: 'a longer text',
    };
    const { intents, doubleClick } = board(table({}, texts));

    doubleClick(100, 250);

    const width = widthFor('a longer text') + 16;
    expect(intents).toMatchObject(saved({ [`columns/${ids.c1}`]: column(1, width) }));
  });

  it('OBJ-08 AK5: with an endless text should stop growing at some point', () => {
    const texts = { [cellField(ids.r1, ids.c1)]: 'word '.repeat(100) };
    const { intents, doubleClick } = board(table({}, texts));

    doubleClick(100, 270);

    expect(intents).toMatchObject(saved({ [`columns/${ids.c1}`]: column(1, 600) }));
  });

  it('OBJ-08 AK5: with an empty column should leave it as it is', () => {
    const { intents, doubleClick } = board(table());

    doubleClick(100, 250);

    expect(intents).toEqual([]);
  });

  it('OBJ-08 AK5: with a row should make it as low as its text allows', () => {
    const { intents, doubleClick } = board(table());

    doubleClick(150, 220);

    expect(intents).toMatchObject(saved({ [`rows/${ids.r2}`]: row(2, 32) }));
  });

  it('OBJ-10 AK5: with a kanban board should count the texts of the cards as well', () => {
    const props = { parent: 'k', slot: { column: ids.c1, rank: rank(1) } };
    const card = testObject('c', 'card', props, 'm'.repeat(40));
    const { intents, doubleClick } = board(kanban(), card);

    doubleClick(282, 380);

    const width = widthFor('m'.repeat(40)) + 48;
    expect(width).toBeGreaterThan(160);
    expect(intents).toMatchObject(saved({ [`columns/${ids.c1}`]: { rank: rank(1), width } }));
  });
});

describe('the order of rows and columns', () => {
  it.each([
    [
      'the first column behind the second',
      [50, 100],
      [160, 100],
      'columns',
      [ids.c2, ids.c1, ids.c3],
    ],
    ['the last column to the front', [250, 100], [20, 100], 'columns', [ids.c3, ids.c1, ids.c2]],
    ['the first row to the end', [0, 130], [0, 270], 'rows', [ids.r2, ids.r3, ids.r1]],
  ] as const)(
    'OBJ-08 AK5: with %s should save the new order',
    (...[, [fromX, fromY], [toX, toY], kind, order]) => {
      const { scene, intents, send } = board(table());
      send('pointerdown', fromX, fromY);
      send('pointermove', toX, toY);
      const shown = orderOf(scene.get('t')?.object)[kind];
      send('pointerup', toX, toY);

      expect(shown).toEqual(order);
      expect(intents).toHaveLength(1);
    },
  );

  it('OBJ-08 AK5: with a column moved only a little should change nothing', () => {
    const { intents, drag } = board(table());

    drag([50, 100], [80, 100]);

    expect(intents).toEqual([]);
  });

  it('OBJ-10 AK5: with a column of a kanban board dragged should only save the column', () => {
    const { scene, intents, drag } = board(kanban());
    const top = (scene.get('k')?.rect.y ?? 0) + 300 + 50;

    drag([144, top], [360, top]);

    const [intent] = intents;
    const operations = intent?.type === 'commit' ? intent.operations : [];
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({ op: 'set', object: 'k' });
  });

  it('OBJ-08 AK5: with a single column should offer nothing to order', () => {
    const { send, cursor } = board(
      table({ [`columns/${ids.c2}`]: null, [`columns/${ids.c3}`]: null }),
    );

    send('pointermove', 50, 100);

    expect(cursor()).toBe('default');
  });
});

describe('who may change what', () => {
  it('OBJ-08 AK5: with a locked table should not change a line', () => {
    const { intents, drag } = board(table({ locked: true }));

    drag([100, 250], [140, 250]);

    expect(intents.filter(({ type }) => type === 'commit')).toEqual([]);
  });
});
