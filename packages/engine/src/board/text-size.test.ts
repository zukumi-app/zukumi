import { emptyTextField } from '@zukumi/model';
import { expect, it } from 'vitest';
import { richText, testMeasure, testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';

type Place = readonly [x: number, y: number];

/** One selected line from 0, 100 on the screen, 80 wide with letters of 16. */
function textBoard(sizing: 'auto' | 'fixed' = 'auto') {
  const props = { x: -500, y: -200, width: 80, sizing, fontSize: 16 } as const;
  const text = { ...emptyTextField('a'), content: richText('ten signs.') };
  const object = { ...testObject('a', 'text', props), texts: { text } };
  const tools = setUp(object);
  tools.scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  tools.selection.set(['a'], 'pointer');
  const drag = (from: Place, to: Place): void => {
    tools.send('pointerdown', ...from);
    tools.send('pointermove', ...to);
    tools.send('pointerup', ...to);
  };
  return { ...tools, height: tools.scene.get('a')?.box.height ?? 0, drag };
}

const saved = (props: object): object[] => [{ type: 'commit', operations: [{ op: 'set', props }] }];

it('OBJ-02: with a corner dragged should scale letters and width in one step', () => {
  const { height, intents, drag } = textBoard();

  drag([80, 100 + height], [160, 100 + 2 * height]);

  expect(intents).toMatchObject(saved({ width: 160, fontSize: 32 }));
  expect(intents[0]).not.toHaveProperty(['operations', 0, 'props', 'sizing']);
});

it('OBJ-02: with a side dragged should only change the width, also on a single low line', () => {
  const { height, intents, drag } = textBoard();

  drag([80, 100 + height / 2], [140, 100 + height / 2]);

  expect(intents).toMatchObject(saved({ width: 140, sizing: 'fixed' }));
  expect(intents[0]).not.toHaveProperty(['operations', 0, 'props', 'fontSize']);
});

it.each([
  ['the grip above the corner', 94, 'nwse-resize'],
  ['the corner itself', 100, 'nwse-resize'],
  ['the middle of the side', 110, 'ew-resize'],
  ['the lower corner', 121, 'nesw-resize'],
  ['the grip below the corner', 127, 'nesw-resize'],
])('OBJ-02: with a low text and the pointer at %s should show what it does', (_name, y, cursor) => {
  const tools = textBoard();

  tools.send('pointermove', 0, y);

  expect(tools.cursor()).toBe(cursor);
});

it('OBJ-02: with another height entered should scale the letters', () => {
  const { height, interaction, intents } = textBoard('fixed');

  interaction.run({ type: 'resize', height: 2 * height });

  expect(intents).toMatchObject(saved({ width: 160, fontSize: 32 }));
});
