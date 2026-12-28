import type { BoardObject, DocumentView } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, shallowRef, toValue } from 'vue';
import { boardObject, viewOf } from '../test-support';
import { useBoardFrameGoals } from './frame-goals';

beforeEach(() => {
  vi.stubGlobal('computed', computed);
  vi.stubGlobal('toValue', toValue);
  return () => {
    vi.unstubAllGlobals();
  };
});

const frame = (id: string, props: Parameters<typeof boardObject<'frame'>>[1] = {}) =>
  boardObject('frame', { position: `V${id}`, ...props }, { id });

function open(objects: readonly BoardObject[], selection: string[] = [], mayProtect = false) {
  const revision = shallowRef(0);
  const session: { view: DocumentView } = { view: viewOf(...objects) };
  const { frames, goals } = useBoardFrameGoals({
    desk: { session },
    state: { revision, engineState: shallowRef({ selection }) },
    habits: { mayProtect: shallowRef(mayProtect) },
  });
  return {
    frames: () => frames.value.map(({ id }) => id),
    goals: () => goals.value.map(({ id }) => id),
    change: (...next: BoardObject[]) => {
      session.view = viewOf(...next);
      revision.value += 1;
    },
  };
}

it('with other objects on the board should offer only frames', () => {
  expect(open([frame('1'), boardObject('note')]).frames()).toEqual(['1']);
});

it.each([
  ['a locked frame', { locked: true }, true, []],
  ['a protected frame', { protected: true }, false, []],
  ['a protected frame and full access', { protected: true }, true, ['1']],
])('with %s should offer it only if it may change', (_case, props, mayProtect, expected) => {
  expect(open([frame('1', props)], [], mayProtect).frames()).toEqual(expected);
});

it('with frames selected should offer neither them nor what they hold', () => {
  const objects = [frame('3'), frame('1'), frame('2', { parent: '1' })];

  expect(open(objects, ['1']).goals()).toEqual(['3']);
});

it('with several frames should name them in the order of the list', () => {
  expect(open([frame('2'), frame('3'), frame('1')]).goals()).toEqual(['1', '2', '3']);
});

it('with a frame added should notice it', () => {
  const board = open([frame('1')]);
  board.frames();

  board.change(frame('1'), frame('2'));

  expect(board.frames()).toEqual(['1', '2']);
});

it('with no board yet should offer nothing', () => {
  const { frames, goals } = useBoardFrameGoals({
    desk: null,
    state: { revision: shallowRef(0), engineState: shallowRef(null) },
    habits: { mayProtect: shallowRef(true) },
  });

  expect([frames.value, goals.value]).toEqual([[], []]);
});
