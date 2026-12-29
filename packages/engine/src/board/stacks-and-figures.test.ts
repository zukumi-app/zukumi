import type { BoardObject, Id, StackProps } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { testObject } from '../test-support.ts';
import { endBelow } from './linking.ts';
import { setUp } from './test-support.ts';

const stack = (fan: StackProps['fan']): BoardObject => testObject('s', 'stack', { x: 300, fan });
const held = (id: Id, rank: string): BoardObject =>
  testObject(id, 'note', { parent: 's', rank, x: 300, y: 0 });
const notes = [held('top', 'V00001'), held('low', 'V00002')];

describe('a closed stack on the board', () => {
  it('NOT-10 AK1: with everything selected should count as one object', () => {
    const { interaction, selection } = setUp(stack('closed'), ...notes);

    interaction.run({ type: 'select_all' });

    expect(selection.ids.toSorted()).toEqual(['a', 's']);
  });

  it('NOT-10 AK1: with a marquee around it should select the stack alone', () => {
    const { selection, send } = setUp(stack('closed'), ...notes);

    // Its corner is at 800 and 300 on the screen.
    send('pointerdown', 780, 280);
    send('pointermove', 990, 590);
    send('pointerup', 990, 590);

    expect(selection.ids).toEqual(['s']);
  });

  it('NOT-10 AK1: with its top note dragged should move the stack with all of its notes', () => {
    const { intents, selection, send } = setUp(stack('closed'), ...notes);

    send('pointerdown', 850, 400);
    send('pointermove', 850, 460, { ctrlKey: true });
    send('pointerup', 850, 460, { ctrlKey: true });

    const moved = intents.flatMap((intent) => (intent.type === 'commit' ? intent.operations : []));
    expect(selection.ids).toEqual(['s']);
    expect(moved.map(({ object }) => object).toSorted()).toEqual(['low', 's', 'top']);
    expect(moved.some((change) => change.op === 'set' && 'parent' in change.props)).toBe(false);
  });

  it('NOT-10 AK1: with the stack deleted should delete its notes as well', () => {
    const { interaction, intents, selection } = setUp(stack('closed'), ...notes);
    selection.set(['s'], 'keyboard');

    interaction.run({ type: 'delete' });

    const gone = intents.flatMap((intent) => (intent.type === 'commit' ? intent.operations : []));
    expect(gone.filter(({ op }) => op === 'delete').map(({ object }) => object)).toEqual([
      'top',
      'low',
      's',
    ]);
  });

  it('BAR-01 AK1: with the keyboard should be reached once, whatever lies in it', () => {
    const { interaction, selection } = setUp(stack('closed'), ...notes);

    const reached = [0, 1, 2].map(() => {
      interaction.run({ type: 'focus_next' });
      return selection.focus;
    });

    expect(reached).toEqual(['a', 's', 's']);
  });

  it('OBJ-04: with a connector let go on it should connect the stack, not its top note', () => {
    const { scene } = setUp(stack('closed'), ...notes);

    expect(endBelow(scene, { x: 400, y: 100 }, null, { zoom: 1, isExact: false }).object).toBe('s');
  });
});

describe('an open stack on the board', () => {
  it('BAR-01 AK1: with the keyboard should lead to its notes right after the stack', () => {
    const { interaction, selection } = setUp(stack('open'), ...notes);

    const reached = [0, 1, 2, 3].map(() => {
      interaction.run({ type: 'focus_next' });
      return selection.focus;
    });

    expect(reached).toEqual(['a', 's', 'low', 'top']);
  });

  it('NOT-10 AK2: with a note clicked should select this note', () => {
    const { selection, send } = setUp(stack('open'), ...notes);

    send('pointerdown', 830, 400);
    send('pointerup', 830, 400);

    expect(selection.ids).toEqual(['low']);
  });
});

it('WRK-09 AK1: with a figure laid into a frame should belong to it', () => {
  const { intents, send } = setUp(
    testObject('f', 'frame', { x: -480, y: -280, width: 460, height: 560 }),
    testObject('p', 'person_figure', { x: 300, y: 100 }),
  );

  send('pointerdown', 830, 450);
  send('pointermove', 230, 450, { ctrlKey: true });
  send('pointerup', 230, 450, { ctrlKey: true });

  const [moved] = intents.flatMap((intent) => (intent.type === 'commit' ? intent.operations : []));
  expect(moved).toMatchObject({ op: 'set', object: 'p', props: { parent: 'f', x: -300 } });
});
