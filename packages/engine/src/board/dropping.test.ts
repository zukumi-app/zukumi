import type { BoardObject, Id, Operation, Point, StackProps } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { withPlacesInHolders } from './dropping.ts';
import { setUp } from './test-support.ts';

const stack = (fan: StackProps['fan']): BoardObject =>
  testObject('s', 'stack', { x: 1000, y: 0, fan });
const held = (id: Id, rank: string): BoardObject =>
  testObject(id, 'note', { parent: 's', rank, x: 1000 });

function lay(ids: readonly Id[], by: Point, ...objects: BoardObject[]) {
  const scene = new Scene(() => undefined);
  scene.load(new TestDocument(...objects));
  const operations = ids.map((object): Operation => ({ op: 'set', object, props: {} }));
  return withPlacesInHolders(operations, scene, ids, by).map((operation) =>
    operation.op === 'set' ? operation.props : null,
  );
}

describe('notes and stacks', () => {
  it('ZFL-10 AK4: with a note laid on a closed stack should put it on top', () => {
    const objects = [stack('closed'), held('a', 'V00001'), testObject('n', 'note')];

    const [props] = lay(['n'], { x: 1050, y: 20 }, ...objects);

    expect(props).toMatchObject({ parent: 's' });
    expect(String(props?.['rank']) < 'V00001').toBe(true);
  });

  it('NOT-10 AK1: with several notes laid on it at once should keep the order they lie in', () => {
    const objects = [
      stack('closed'),
      held('a', 'V00001'),
      testObject('lower', 'note', { order: 'V1' }),
      testObject('upper', 'note', { order: 'V2', x: 20 }),
    ];

    const [upper, lower] = lay(['upper', 'lower'], { x: 1000, y: 0 }, ...objects);

    const ranks = [String(upper?.['rank']), String(lower?.['rank']), 'V00001'];
    expect(ranks).toEqual(ranks.toSorted());
    expect(new Set(ranks).size).toBe(3);
  });

  it('NOT-10 AK2: with a note taken to another place in an open stack should lie there', () => {
    // From left to right: c, b, a.
    const objects = [stack('open'), held('a', 'V00001'), held('b', 'V00002'), held('c', 'V00003')];

    const [props] = lay(['c'], { x: 130, y: 0 }, ...objects);

    expect(props).toMatchObject({ parent: 's' });
    const rank = String(props?.['rank']);
    expect(rank > 'V00001' && rank < 'V00002').toBe(true);
  });

  it('NOT-10 AK2: with a note taken out of an open stack should let it go where it lies', () => {
    const objects = [stack('open'), held('a', 'V00001'), held('b', 'V00002')];

    const [props] = lay(['a'], { x: 0, y: 900 }, ...objects);

    expect(props).toEqual({ parent: null, rank: null, x: 1100, y: 900 });
  });

  it('with the whole stack moved should not take its notes out', () => {
    const objects = [stack('open'), held('a', 'V00001')];

    expect(lay(['s', 'a'], { x: 0, y: 900 }, ...objects)).toEqual([{}, {}]);
  });

  it('with a note laid down beside every stack should change nothing about it', () => {
    expect(lay(['n'], { x: 10, y: 0 }, stack('closed'), testObject('n', 'note'))).toEqual([{}]);
  });
});

describe('new objects', () => {
  const place = (kind: 'note' | 'card', x: number, ...objects: BoardObject[]) => {
    const { send, intents, interaction } = setUp(...objects);
    interaction.setTool(kind, false);
    // The zero point of the board is in the middle of the view, at 500 and 300.
    send('pointerdown', 500 + x, 400);
    send('pointerup', 500 + x, 400);
    return intents.flatMap((intent) => (intent.type === 'commit' ? intent.operations : []));
  };

  it('ZFL-10 AK4: with the note tool used on a stack should create the note on top of it', () => {
    const [created] = place('note', 1100, stack('closed'), held('b', 'V00001'));

    expect(created).toMatchObject({ op: 'create', kind: 'note', props: { parent: 's' } });
  });

  it('ZFL-10 AK4: with the card tool used on a column should create the card in it', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    const column = { rank: 'V00001', width: 264 };
    const kanban = testObject('k', 'kanban', { x: 600, [`columns/${id}`]: column });

    const [created] = place('card', 700, kanban);

    expect(created).toMatchObject({ props: { parent: 'k', slot: { column: id } } });
  });

  it('ZFL-10 AK4: with the note tool used beside a stack should create a note of its own', () => {
    const [created] = place('note', 700, stack('closed'));

    expect(created).toMatchObject({ op: 'create', kind: 'note' });
    expect(created).not.toHaveProperty('props.rank');
  });
});

it('NOT-10 AK2: with a closed stack opened should write on its top note', () => {
  const { interaction, intents, selection } = setUp(
    stack('closed'),
    held('b', 'V00002'),
    held('c', 'V00001'),
  );
  selection.focus = 's';

  interaction.run({ type: 'open_focused' });

  expect(intents).toMatchObject([{ type: 'write', object: { id: 'c' }, field: 'text' }]);
  expect(selection.ids).toEqual(['c']);
});
