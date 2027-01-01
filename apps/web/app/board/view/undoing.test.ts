import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { showNotice } from '~/notice/notices';
import { useBoardUndoing } from './changing';

vi.mock('~/notice/notices');

const mayEdit = shallowRef(true);
const desk = {
  undo: vi.fn<() => boolean>(),
  redo: vi.fn<() => boolean>(),
  perform: vi.fn<() => void>(),
};

beforeEach(() => {
  mayEdit.value = true;
  return () => {
    vi.resetAllMocks();
  };
});

const undoing = () =>
  useBoardUndoing({ desk, phase: { mayEdit }, tellers: { text: (name) => name } });

it.each(['undo', 'redo'] as const)(
  'WRK-11 AK5: with nothing to be changed on the full screen should not %s',
  (step) => {
    mayEdit.value = false;

    undoing()[step]();

    expect(desk[step]).not.toHaveBeenCalled();
    expect(showNotice).not.toHaveBeenCalled();
  },
);

it.each([
  ['undo', 'done.undoNothing'],
  ['redo', 'done.redoNothing'],
] as const)('with nothing left to %s should say so', (step, text) => {
  desk[step].mockReturnValue(false);

  undoing()[step]();

  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text });
});
