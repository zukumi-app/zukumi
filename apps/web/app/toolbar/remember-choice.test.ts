import { completePreferences } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { rememberChoice } from './remember-choice';

const memory = { ...completePreferences(), recentShapes: ['star' as const] };

it('ZFL-10 AK6: with a shape chosen should use it next time and list it first', () => {
  const change = rememberChoice(memory, { tool: 'shape', look: { variant: 'arrow' } });

  expect(change?.toolDefaults?.shape.variant).toBe('arrow');
  expect(change?.recentShapes).toEqual(['arrow', 'star']);
});

it('OBJ-14 AK7: with look after look chosen for a shape should keep all of them', () => {
  const filled = rememberChoice(memory, { tool: 'shape', look: { fill: 'mint' } });
  const lined = rememberChoice(
    { ...memory, ...filled },
    { tool: 'shape', look: { strokeStyle: 'dashed', align: 'start' } },
  );

  expect(lined?.toolDefaults?.shape).toEqual({
    ...memory.toolDefaults.shape,
    ...{ fill: 'mint', strokeStyle: 'dashed', align: 'start' },
  });
});

it('ZFL-10 AK6: with a colour chosen should keep the shape and the choices of other tools', () => {
  const change = rememberChoice(memory, { tool: 'connector', look: { color: 'brick' } });

  expect(change).toEqual({
    toolDefaults: {
      ...memory.toolDefaults,
      connector: { ...memory.toolDefaults.connector, color: 'brick' },
    },
    recentShapes: ['star'],
  });
});

it('with the same choice again should save nothing', () => {
  const { fill } = memory.toolDefaults.shape;

  expect(rememberChoice(memory, { tool: 'shape', look: { fill } })).toBeNull();
});
