import { completePreferences } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { ofKind } from '../selection/properties';
import { changeObjects } from '../selection/changing-properties';
import { rememberChoice } from '../toolbar/remember-choice';
import { templatesFrom } from '../toolbar/templates';
import { connectorBar, habitsOf, swappedTips } from './connector-bar';
import { lineIcon } from './line-icon';

const look = {
  startTip: 'dot',
  endTip: 'triangle',
  route: 'curved',
  avoidsObjects: false,
  jumpsLines: true,
  strokeWidth: 4,
  strokeStyle: 'dashed',
  color: 'brick',
} as const;
const first = boardObject('connector', look);

it('OBJ-04 AK5: with one connector should show its look and offer its label', () => {
  const bar = connectorBar(ofKind([first], 'connector'));

  expect(bar).toEqual({ ...look, canSwap: true, labelTarget: first });
  expect(lineIcon(bar)).toBe('routeCurved');
});

it('OBJ-04 AK17: with several equal connectors should show their look without a label target', () => {
  const second = boardObject('connector', look);

  const bar = connectorBar(ofKind([first, second], 'connector'));

  expect(bar).toEqual({ ...look, canSwap: true, labelTarget: undefined });
});

it('OBJ-04 AK17: with mixed values should keep only the common choices selected', () => {
  const second = boardObject('connector', { endTip: 'triangle', strokeWidth: 4 });

  const bar = connectorBar(ofKind([first, second], 'connector'));

  expect(bar).toEqual({
    startTip: undefined,
    endTip: 'triangle',
    route: undefined,
    avoidsObjects: undefined,
    jumpsLines: true,
    strokeWidth: 4,
    strokeStyle: undefined,
    color: undefined,
    canSwap: true,
    labelTarget: undefined,
  });
});

it.each([
  ['a right-angled line', { route: 'elbow' }, []],
  ['one that runs through objects', { route: 'elbow', avoidsObjects: false }, ['avoidsObjects']],
  ['a straight line, which never runs around objects', { avoidsObjects: false }, []],
  ['a straight line that jumps over none', { jumpsLines: false }, ['jumpsLines']],
  ['a curved line, which never jumps', { route: 'curved', jumpsLines: false }, []],
] as const)(
  'PER-03 AK3: with %s should count only habits with an effect as in use',
  (_case, props, expected) => {
    const line = boardObject('connector', { route: 'straight', ...props });

    const habits = habitsOf(connectorBar(ofKind([line], 'connector')));

    expect(habits.filter(({ isInUse }) => isInUse).map(({ name }) => name)).toEqual(expected);
  },
);

it('OBJ-04 AK17: with only the widths mixed should show a neutral line button', () => {
  const second = boardObject('connector', { ...look, strokeWidth: 1 });
  const bar = connectorBar(ofKind([first, second], 'connector'));

  const icon = lineIcon(bar);

  expect(icon).toBeUndefined();
  expect(bar.route).toBe('curved');
  expect(bar.strokeStyle).toBe('dashed');
});

it('OBJ-04 AK13: with different but individually symmetric lines should disable swapping', () => {
  const lines = (['arrow', 'dot'] as const).map((tip) =>
    boardObject('connector', { startTip: tip, endTip: tip }),
  );

  const bar = connectorBar(ofKind(lines, 'connector'));

  expect(bar.canSwap).toBe(false);
  expect(bar.startTip).toBeUndefined();
  expect(bar.endTip).toBeUndefined();
});

it('OBJ-04 AK17: with mixed connectors should apply just the chosen width to both', () => {
  const second = boardObject('connector');

  const changes = changeObjects([first, second], 'connector', { strokeWidth: 1 });

  expect(changes).toEqual([
    { op: 'set', object: first.id, props: { strokeWidth: 1 } },
    { op: 'set', object: second.id, props: { strokeWidth: 1 } },
  ]);
});

it('OBJ-04 AK17: with a new dash style should keep all other choices for the next connector', () => {
  const memory = completePreferences();
  const toolDefaults = { ...memory.toolDefaults, connector: look };

  const patch = rememberChoice(
    { ...memory, toolDefaults },
    { tool: 'connector', look: { strokeStyle: 'dotted' } },
  );

  expect(templatesFrom(patch?.toolDefaults ?? toolDefaults).connector.props).toMatchObject({
    ...look,
    strokeStyle: 'dotted',
  });
});

it('OBJ-04 AK13: with swapped mixed ends should remember only the new common tip', () => {
  const second = boardObject('connector', { endTip: 'triangle' });
  const bar = connectorBar(ofKind([first, second], 'connector'));
  const memory = completePreferences();

  const patch = rememberChoice(memory, { tool: 'connector', look: swappedTips(bar) });

  expect(patch?.toolDefaults?.connector).toEqual({
    ...memory.toolDefaults.connector,
    startTip: 'triangle',
  });
});
