import { cellField, type BoardObject } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { testObject } from '../test-support.ts';
import { board, column, ids, orderOf, rank, saved, table } from './test-support/tables.ts';
import type { TableSetUp } from './test-support/tables.ts';

/** The same board in a language that is written from the right. */
function arabic(...objects: Parameters<typeof board>): TableSetUp {
  const tools = board(...objects);
  tools.scene.setCaptionTools({ language: 'ar', personName: () => null });
  return tools;
}

/** The cell of the first row that lies there. */
function fieldBelow({ scene }: TableSetUp, x: number): string | null {
  const entry = scene.get('t');
  return entry === undefined ? null : scene.fieldAt(entry, { x: x - 500, y: -190 });
}

/** Its columns from 6, 150 to 558, 398 on the screen. */
const kanban = testObject('k', 'kanban', {
  ...{ x: -500, y: -200, height: 300 },
  [`columns/${ids.c1}`]: { rank: rank(1), width: 264 },
  [`columns/${ids.c2}`]: { rank: rank(2), width: 264 },
});
const cardIn = (id: string, slot: string): BoardObject =>
  testObject(id, 'card', { parent: 'k', slot: { column: slot, rank: rank(1) } });

describe('a table on a board in Arabic', () => {
  it('OBJ-08: with its columns should have the first one on the right', () => {
    const fields = [50, 150, 250].map((x) => fieldBelow(arabic(table()), x));

    expect(fields).toEqual([ids.c3, ids.c2, ids.c1].map((id) => cellField(ids.r1, id)));
  });

  it('OBJ-08: with the language changed back should look as before', () => {
    const tools = arabic(table());

    tools.scene.setCaptionTools({ language: 'en', personName: () => null });

    expect(fieldBelow(tools, 50)).toBe(cellField(ids.r1, ids.c1));
  });

  it('OBJ-08 AK5: with the line behind a column dragged to the left should widen it there', () => {
    const { intents, drag } = arabic(table());

    drag([200, 250], [160, 250]);

    expect(intents).toMatchObject(saved({ x: -540, [`columns/${ids.c1}`]: column(1, 140) }));
  });

  it('OBJ-08 AK5: with a row made higher should stay where it is', () => {
    const { scene, drag } = arabic(table());

    drag([150, 220], [150, 250]);

    expect(scene.get('t')?.rect.x).toBe(-500);
  });

  it.each([
    { name: 'the first column to the left', from: 250, to: 140, order: [ids.c2, ids.c1, ids.c3] },
    {
      name: 'the last column to the right end',
      from: 50,
      to: 280,
      order: [ids.c3, ids.c1, ids.c2],
    },
  ])('OBJ-08 AK5: with $name should save the new order', ({ from, to, order }) => {
    const { scene, send } = arabic(table());
    send('pointerdown', from, 100);

    send('pointermove', to, 100);

    expect(orderOf(scene.get('t')?.object).columns).toEqual(order);
  });

  it('OBJ-08 AK5: with a chosen column nudged to the left should bring it further back', () => {
    const { interaction, intents, drag } = arabic(table());
    drag([250, 100], [250, 100]);

    interaction.run({ type: 'nudge', dx: -1, dy: 0 });

    expect(interaction.chosenLine).toBe(`columns/${ids.c1}`);
    expect(intents).toMatchObject(saved({ [`columns/${ids.c1}`]: { width: 100 } }));
  });

  it('OBJ-08 AK5: with a chosen column deleted should keep its right edge', () => {
    const { interaction, intents, drag } = arabic(table());
    drag([250, 100], [250, 100]);

    interaction.run({ type: 'delete' });

    expect(intents).toMatchObject(saved({ x: -400, [`columns/${ids.c1}`]: null }));
  });
});

describe('a kanban board in Arabic', () => {
  it('OBJ-10: with cards should have those of the first column on the right', () => {
    const { scene } = arabic(kanban, cardIn('a', ids.c1), cardIn('b', ids.c2));

    const [first = 0, second = 0] = ['a', 'b'].map((id) => scene.get(id)?.rect.x);

    expect(first - second).toBe(264 + 16);
  });

  it.each([
    ['right', 420, ids.c1],
    ['left', 150, ids.c2],
  ])('OBJ-10: with a card laid down on the %s should put it into that column', (_side, x, slot) => {
    const { interaction, intents, send } = arabic(kanban);
    interaction.setTool('card', false);

    send('pointerdown', x, 300);
    send('pointerup', x, 300);

    expect(intents[0]).toMatchObject({
      operations: [{ op: 'create', props: { slot: { column: slot } } }],
    });
  });

  it('OBJ-10 AK5: with a column widened should keep its right edge', () => {
    const { scene, send } = arabic(kanban);
    const before = scene.get('k')?.rect;
    send('pointerdown', 288, 380);

    send('pointermove', 248, 380);

    const after = scene.get('k')?.rect;
    expect(after?.width).toBe((before?.width ?? 0) + 40);
    expect(after?.x).toBe((before?.x ?? 0) - 40);
  });
});
