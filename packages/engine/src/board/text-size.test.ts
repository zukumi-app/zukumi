import { emptyTextField } from '@zukumi/model';
import { expect, it } from 'vitest';
import { richText, testMeasure, testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';

type Place = readonly [x: number, y: number];

/** One selected line from 0, 100 on the screen, 80 wide with letters of 16. */
function textBoard(sizing: 'auto' | 'fixed' = 'auto', fontSize = 16) {
  const props = { x: -500, y: -200, width: 80, sizing, fontSize } as const;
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

it('OBJ-02: with a corner dragged should only take whole sizes, with the frame around the letters', () => {
  const { height, scene, send, intents } = textBoard();
  send('pointerdown', 80, 100 + height);

  const shown = [82, 88, 91, 97, 103].map((x) => {
    send('pointermove', x, 100 + (height * x) / 80);
    const { object, box } = scene.get('a') ?? {};
    return [object?.kind === 'text' ? object.props.fontSize : null, box?.width];
  });
  send('pointerup', 103, 100 + (height * 103) / 80);

  expect(shown).toEqual([
    [16, 80],
    [18, 90],
    [18, 90],
    [19, 95],
    [21, 105],
  ]);
  expect(intents).toMatchObject(saved({ width: 105, fontSize: 21 }));
});

it('OBJ-02: with the upper left corner dragged should keep the lower right one in place', () => {
  const { height, scene, send } = textBoard('fixed');
  send('pointerdown', 0, 100);

  send('pointermove', -23, 100 - (height * 23) / 80);

  const { x = 0, width = 0 } = scene.get('a')?.box ?? {};
  expect(width).toBe(105);
  expect(x + width).toBe(-420);
});

it('OBJ-02: with a size between two numbers should keep it until the corner is dragged', () => {
  const { height, intents, drag } = textBoard('fixed', 33.435);
  const corner: Place = [80, 100 + height];

  drag(corner, corner);
  expect(intents).toEqual([]);

  drag(corner, [160, 100 + 2 * height]);
  expect(intents).toMatchObject(saved({ fontSize: 67 }));
});

it('OBJ-02: with any height entered should take the closest whole size', () => {
  const { height, interaction, intents } = textBoard('fixed');

  interaction.run({ type: 'resize', height: 1.29 * height });

  expect(intents).toMatchObject(saved({ width: 105, fontSize: 21 }));
});
