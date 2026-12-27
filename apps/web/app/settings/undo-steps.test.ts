import { expect, it } from 'vitest';
import { canUndo, undoLatest, type Step } from './undo-steps';

const steps: readonly Step[] = [{ wheel: 'pan' }, { colorScheme: 'dark', wheel: 'zoom' }];

it('PER-01 AK2: with a section should take back its latest change and keep the others', () => {
  const undone = undoLatest(steps, ['wheel', 'nudgeStep']);

  expect(undone.restored).toEqual({ wheel: 'zoom' });
  expect(undone.steps).toEqual([{ wheel: 'pan' }, { colorScheme: 'dark' }]);
});

it('PER-01 AK2: with all settings should take back the whole latest step', () => {
  const undone = undoLatest(steps, ['wheel', 'colorScheme']);

  expect(undone.restored).toEqual({ colorScheme: 'dark', wheel: 'zoom' });
  expect(undone.steps).toEqual([{ wheel: 'pan' }]);
});

it('PER-01 AK2: with nothing changed in a section should leave everything as it is', () => {
  expect(canUndo(steps, ['timerSound'])).toBe(false);
  expect(undoLatest(steps, ['timerSound'])).toEqual({ steps, restored: {} });
});
