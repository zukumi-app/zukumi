import { orderBetween } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { simpleOutline } from '../render/simple-outline.ts';
import { orderGripMark } from './line-marks.ts';
import { board, column, ids, looks, rank, saved, table } from './test-support/tables.ts';

describe('a table that is not selected', () => {
  it('OBJ-08 AK5: with a line dragged should change the column and select the table', () => {
    const { intents, selection, drag } = board(table());
    selection.set([], 'pointer');

    drag([100, 250], [140, 250]);

    expect(intents).toMatchObject(saved({ [`columns/${ids.c1}`]: column(1, 140) }));
    expect(selection.ids).toEqual(['t']);
  });

  it('OBJ-08 AK5: with a line below the pointer should show it beforehand', () => {
    const { interaction, selection, send, cursor } = board(table());
    selection.set([], 'pointer');

    send('pointermove', 100, 250);
    const [shown, sign] = [cursor(), interaction.lineBelow];
    send('pointermove', 150, 250);

    expect(shown).toBe('ew-resize');
    expect(sign).toEqual({ object: 't', grip: `size/columns/${ids.c1}` });
    expect(interaction.lineBelow).toBeNull();
  });

  it('OBJ-08 AK5: with a click that adds to the selection should mean the whole table', () => {
    const { intents, selection, send } = board(table());
    selection.set(['a'], 'pointer');

    send('pointerdown', 100, 250, { shiftKey: true });
    send('pointerup', 100, 250, { shiftKey: true });

    expect(selection.ids).toEqual(['a', 't']);
    expect(intents).toEqual([]);
  });

  it('OBJ-08 AK5: with several objects selected should move them all from a line', () => {
    const { intents, selection, drag } = board(table());
    selection.set(['a', 't'], 'pointer');

    drag([100, 250], [140, 250]);

    const operations = intents.flatMap((intent) =>
      intent.type === 'commit' ? intent.operations : [],
    );
    expect(operations).toHaveLength(2);
    expect(operations[0]).not.toHaveProperty(['props', `columns/${ids.c1}`]);
  });

  it('OBJ-08 AK5: with a finger on a line should not change the column', () => {
    const { scene, selection, send } = board(table());
    selection.set([], 'pointer');

    send('pointerdown', 100, 250, { pointerType: 'touch' });
    send('pointermove', 140, 250, { pointerType: 'touch' });
    send('pointerup', 140, 250, { pointerType: 'touch' });

    expect(scene.get('t')?.box.width).toBe(300);
  });
});

describe('the grips of a table that is not selected', () => {
  it.each([
    ['inside', 50, 150, 't'],
    ['just above the grips', 50, 95, 't'],
    ['far from', 50, 60, null],
  ])('OBJ-08 AK5: with the pointer %s it should show its grips', (_name, x, y, below) => {
    const { interaction, selection, send } = board(table());
    selection.set([], 'pointer');

    send('pointermove', x, y);

    expect(interaction.tableBelow).toBe(below);
  });

  it('OBJ-08 AK5: with the grip of a column clicked should choose table and column', () => {
    const { interaction, intents, selection, drag } = board(table());
    selection.set([], 'pointer');

    drag([50, 97], [50, 97]);

    expect(selection.ids).toEqual(['t']);
    expect(interaction.chosenLine).toBe(`columns/${ids.c1}`);
    expect(intents).toEqual([]);
  });

  it('OBJ-08 AK5: with the grip of a column dragged should move the column', () => {
    const { intents, selection, drag } = board(table());
    selection.set([], 'pointer');

    drag([50, 100], [170, 100]);

    expect(intents).toMatchObject(
      saved({ [`columns/${ids.c1}`]: { width: 100, rank: orderBetween(rank(2), rank(3)) } }),
    );
  });

  it('OBJ-08 AK5: with a locked table should show no grips', () => {
    const { interaction, selection, send } = board(table({ locked: true }));
    selection.set([], 'pointer');

    send('pointermove', 50, 150);

    expect(interaction.tableBelow).toBeNull();
  });
});

it('OBJ-08 AK5: with a finger near a line of the selected table should change the column', () => {
  const { intents, send } = board(table());

  send('pointerdown', 110, 250, { pointerType: 'touch' });
  send('pointermove', 150, 250, { pointerType: 'touch' });
  send('pointerup', 150, 250, { pointerType: 'touch' });

  expect(intents).toMatchObject(saved({ [`columns/${ids.c1}`]: column(1, 140) }));
});

it('OBJ-08 AK5: with the dragged column removed by somebody else meanwhile should save nothing', () => {
  const { document, scene, intents, send } = board(table());
  send('pointerdown', 100, 250);
  send('pointermove', 140, 250);
  document.put(table({ [`columns/${ids.c1}`]: null }));
  scene.refresh(['t']);

  send('pointermove', 160, 250);
  send('pointerup', 160, 250);

  expect(intents).toEqual([]);
});

it('OBJ-08 AK5: with the table locked by somebody else meanwhile should save nothing', () => {
  const { document, scene, intents, send } = board(table());
  send('pointerdown', 100, 250);
  send('pointermove', 140, 250);
  document.put(table({ locked: true }));
  scene.refresh(['t']);

  send('pointermove', 160, 250);
  send('pointerup', 160, 250);

  expect(intents).toEqual([]);
  expect(scene.get('t')?.object).toEqual(table({ locked: true }));
});

describe('a locked table', () => {
  const line = `columns/${ids.c1}` as const;

  it('OBJ-08 AK5, OBJ-10: with a column chosen should mean it, but neither remove, move nor fit it', () => {
    const { interaction, intents, selection } = board(table({ locked: true }));
    interaction.run({ type: 'choose_line', line });

    interaction.run({ type: 'delete' });
    interaction.run({ type: 'nudge', dx: 1, dy: 0 });
    interaction.run({ type: 'fit_line' });

    expect(interaction.chosenLine).toBe(line);
    expect(selection.ids).toEqual(['t']);
    expect(intents).toEqual([]);
  });

  it('OBJ-10: with protection as well should offer no column', () => {
    const { interaction } = board(table({ locked: true, protected: true }));

    interaction.run({ type: 'choose_line', line });

    expect(interaction.chosenLine).toBeNull();
  });

  it.each(['mouse', 'touch'])(
    'OBJ-10: with two clicks of a %s should write in the cell',
    (pointerType) => {
      const { intents, send } = board(table({ locked: true }));

      for (const type of ['pointerdown', 'pointerup', 'pointerdown', 'pointerup'] as const) {
        send(type, 150, 190, { pointerType });
      }

      expect(intents.at(-1)).toMatchObject({ type: 'write', field: `cell/${ids.r2}/${ids.c2}` });
    },
  );
});

function chosen() {
  const tools = board(table());
  tools.drag([50, 100], [50, 100]);
  return tools;
}

describe('a chosen row or column', () => {
  it('OBJ-08 AK5: with a click on the grip of a column should choose it', () => {
    const { interaction, intents } = chosen();

    expect(interaction.chosenLine).toBe(`columns/${ids.c1}`);
    expect(intents).toEqual([]);
  });

  it('OBJ-08 AK5: with the key to delete should only remove the column', () => {
    const { interaction, intents } = chosen();

    interaction.run({ type: 'delete' });

    expect(intents).toMatchObject(saved({ [`columns/${ids.c1}`]: null }));
    expect(interaction.chosenLine).toBe(`columns/${ids.c2}`);
  });

  it('OBJ-08 AK5: with the last column chosen should keep it and the table', () => {
    const { interaction, intents } = board(
      table({ [`columns/${ids.c2}`]: null, [`columns/${ids.c3}`]: null }),
    );
    interaction.run({ type: 'choose_line', line: `columns/${ids.c1}` });

    interaction.run({ type: 'delete' });

    expect(intents).toEqual([]);
  });

  it('OBJ-08 AK5: with an arrow key along it should change places with its neighbour', () => {
    const { interaction, intents } = chosen();

    interaction.run({ type: 'nudge', dx: 1, dy: 0 });

    const [intent] = intents;
    const [change] = intent?.type === 'commit' ? intent.operations : [];
    const moved = change?.op === 'set' ? change.props[`columns/${ids.c1}`] : null;
    expect(intents).toHaveLength(1);
    expect(moved).toEqual({ width: 100, rank: orderBetween(rank(2), rank(3)) });
  });

  it('OBJ-08 AK5: with an arrow key across it should change nothing', () => {
    const { interaction, intents } = chosen();

    interaction.run({ type: 'nudge', dx: 0, dy: 1 });

    expect(intents).toEqual([]);
  });

  it('OBJ-08 AK5: with the choice cancelled should mean the table again', () => {
    const { interaction, selection } = chosen();

    interaction.run({ type: 'cancel' });

    expect(interaction.chosenLine).toBeNull();
    expect(selection.ids).toEqual(['t']);
  });

  it('OBJ-08 AK5: with it removed by somebody else should no longer be chosen', () => {
    const { interaction, document, scene } = chosen();

    document.put(table({ [`columns/${ids.c1}`]: null }));
    scene.refresh(['t']);

    expect(interaction.chosenLine).toBeNull();
  });
});

it('OBJ-08 AK7: with a chosen column deleted should remove the look of its cells as well', () => {
  const look = { fontSize: 40 };
  const both = looks(ids.r1, { [ids.c1]: look, [ids.c2]: look });
  const { interaction, intents } = board(table(both));
  interaction.run({ type: 'choose_line', line: `columns/${ids.c1}` });

  interaction.run({ type: 'delete' });

  expect(intents).toMatchObject(saved({ [`looks/${ids.r1}`]: { [ids.c2]: look } }));
});

it.each([`columns/${ids.c1}`, `rows/${ids.r1}`] as const)(
  'OBJ-08 AK5: with %s removed by somebody else should only delete the table with the next key',
  (line) => {
    const { interaction, intents, selection, document, scene } = board(table());
    interaction.run({ type: 'choose_line', line });
    document.put(table({ [line]: null }));
    scene.refresh(['t']);

    interaction.run({ type: 'delete' });
    const [first, selected] = [[...intents], selection.ids];
    interaction.run({ type: 'delete' });

    expect(first).toEqual([]);
    expect(selected).toEqual(['t']);
    expect(intents).toMatchObject([{ operations: [{ op: 'delete', object: 't' }] }]);
  },
);

it('OBJ-08 AK5: with a small view should draw the grip of a column as large as in a usual one', () => {
  const mark = orderGripMark({ x: 0, y: 0 }, 'x', 0.25);

  const [body] = mark.type === 'drawing' ? mark.group.items : [];
  const outline = body?.type === 'path' ? simpleOutline(body.path) : null;

  expect(outline?.rect).toEqual({ x: -40, y: -20, width: 80, height: 40 });
});
