import { kinds, type ObjectOf } from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import { newId } from '../connection/test-support';
import type { Note } from './column-plan';
import { filledFrames, framePlan } from './frame-plan';
import { objectOf } from './test-support';

const area = { x: 0, y: 0, width: 520, height: 300 };

function frame(): ObjectOf<'frame'> {
  const props = { ...kinds.frame.defaults(), ...area };
  return objectOf('frame', props, { id: newId() });
}

function note(): Note {
  return objectOf('note', kinds.note.defaults(), { id: newId() });
}

it('NOT-12 AK1: with room in a frame should put the notes into it', () => {
  const target = frame();
  const notes = [note(), note()];

  const { moves } = framePlan([{ frame: target, taken: [], notes }]);

  expect(moves).toHaveLength(2);
  expect(moves.every(({ props }) => props.parent === target.id)).toBe(true);
});

it('with something in the frame already should cover nothing', () => {
  const taken = { x: 40, y: 40, width: 100, height: 100 };

  const { moves } = framePlan([{ frame: frame(), taken: [taken], notes: [note()] }]);

  expect(Number(moves[0]?.props.x)).toBeGreaterThanOrEqual(taken.x + taken.width);
});

it('with more notes than room should let the frame grow downwards', () => {
  const target = frame();
  const notes = Array.from({ length: 6 }, note);

  const { moves } = framePlan([{ frame: target, taken: [], notes }]);

  const grown = moves.find(({ object }) => object === target.id);
  const lowest = Math.max(...moves.map(({ props }) => props.y ?? 0));
  expect(Number(grown?.props.height)).toBeGreaterThan(lowest);
});

it('with notes that come from the frame itself should not count them as taken', () => {
  const target = frame();
  const own = note();
  const takenIn = vi.fn<Parameters<typeof filledFrames>[2]>(() => []);

  const [filled] = filledFrames(new Map([[target, [own.id]]]), () => own, takenIn);
  const asked = takenIn.mock.calls.map(([, without]) => without);

  expect(asked).toEqual([new Set([own.id])]);
  expect(filled?.notes).toEqual([own]);
});
