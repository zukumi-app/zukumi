import { cellField, type TableProps } from '@zukumi/model';
import { expect, it } from 'vitest';
import type { Intent } from '../contract.ts';
import { board, column, ids, row, saved, table } from './test-support/tables.ts';

const columns = [ids.c1, ids.c2, ids.c3].map((id) => `columns/${id}`);
const rows = [ids.r1, ids.r2, ids.r3].map((id) => `rows/${id}`);
const changedIn = (intents: readonly Intent[]): string[] =>
  intents.flatMap((intent) =>
    intent.type === 'commit'
      ? intent.operations.flatMap((change) =>
          change.op === 'set' ? Object.keys(change.props) : [],
        )
      : [],
  );

it('OBJ-08 AK5: with the right side dragged should share the width among the columns', () => {
  const wide: Partial<TableProps> = {};
  wide[`columns/${ids.c1}`] = column(1, 200);
  const { scene, intents, drag } = board(table(wide));

  drag([400, 190], [600, 190]);

  expect(scene.get('t')?.box.width).toBe(400);
  expect(intents).toHaveLength(1);
  expect(intents).toMatchObject(
    saved({
      [`columns/${ids.c1}`]: column(1, 300),
      [`columns/${ids.c2}`]: column(2, 150),
      [`columns/${ids.c3}`]: column(3, 150),
    }),
  );
});

it('OBJ-08 AK5: with the right side dragged should leave the rows alone, even if a text makes one higher', () => {
  const text = Array.from({ length: 6 }, () => 'word').join('\n');
  const { scene, intents, drag } = board(table({}, { [cellField(ids.r1, ids.c1)]: text }));
  const middle = 100 + (scene.get('t')?.box.height ?? 0) / 2;

  drag([300, middle], [360, middle]);

  expect(changedIn(intents).toSorted()).toEqual(columns.toSorted());
});

it('OBJ-08 AK5: with the lower side dragged should share the height among the rows', () => {
  const { intents, drag } = board(table());

  drag([150, 280], [150, 340]);

  expect(changedIn(intents).toSorted()).toEqual(rows.toSorted());
  expect(intents).toMatchObject(saved({ [`rows/${ids.r2}`]: row(2, 80) }));
});

it('OBJ-08 AK5: with a corner dragged should change both in one step', () => {
  const { intents, drag } = board(table());

  drag([300, 280], [360, 340]);

  expect(intents).toHaveLength(1);
  expect(changedIn(intents).toSorted()).toEqual([...columns, ...rows].toSorted());
});

it('OBJ-08 AK5: with a corner pushed together should keep every row and column readable', () => {
  const { intents, drag } = board(table());

  drag([300, 280], [10, 110]);

  expect(intents).toMatchObject(
    saved({ [`columns/${ids.c2}`]: column(2, 48), [`rows/${ids.r2}`]: row(2, 32) }),
  );
});

it('OBJ-08 AK5: with a column removed by somebody else meanwhile should not bring it back', () => {
  const { document, scene, intents, send } = board(table());
  send('pointerdown', 300, 190);
  send('pointermove', 330, 190);
  document.put(table({ [`columns/${ids.c2}`]: null }));
  scene.refresh(['t']);

  send('pointermove', 360, 190);
  send('pointerup', 360, 190);

  expect(changedIn(intents)).not.toContain(`columns/${ids.c2}`);
});
