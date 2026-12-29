import type { WritingSession } from '@zukumi/engine';
import { beforeEach, expect, it, vi } from 'vitest';
import type { CarriedField } from '../first-sentence/carried';
import { layOver } from './frame-style';
import { openStartField } from './start-field';
import { frameOf } from './test-support';

vi.mock(import('./frame-style'));

beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: () =>
      Object.assign(new EventTarget(), {
        ...{ style: {}, value: '', setAttribute: vi.fn<() => void>() },
      }),
  });
  return () => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  };
});

const unused = (): void => undefined;

/** The canvas knows where the text lies as soon as the font is there. */
function canvas(isPlaced: boolean) {
  const frame = frameOf({});
  const now = { isPlaced, tell: unused };
  const writing: WritingSession = {
    frame,
    get isPlaced() {
      return now.isPlaced;
    },
    setContent: () => frame,
    onFrame: (listener) => {
      now.tell = () => {
        listener(frame);
      };
      return unused;
    },
    ...{ start: unused, end: unused },
  };
  return { now, writing };
}

/** Opens the field somebody has come with from the overview. */
function goOnIn(writing: WritingSession | null): CarriedField {
  const element = Object.assign(document.createElement('textarea'), {
    ...{ value: 'Ladder', className: 'before' },
  });
  const carried: CarriedField = {
    ...{ element, isComposing: false, isFor: () => true, openOn: unused, close: unused },
    layOver: vi.fn<() => void>(),
  };
  openStartField({
    ...{ parent: document.createElement('div'), writing, carried, label: 'Note' },
    ...{ keyOf: () => null, goesOn: () => false, left: unused, composed: unused },
  });
  return carried;
}

it('BRD-03 AK1: with the font still on its way should leave the first sentence where it is', () => {
  const { writing } = canvas(false);

  const carried = goOnIn(writing);

  expect(carried.element.className).toBe('before');
  expect(carried.layOver).not.toHaveBeenCalled();
  expect(layOver).not.toHaveBeenCalled();
});

it('BRD-03 AK1: with the font there should lay the first sentence over the board, once', () => {
  const { now, writing } = canvas(false);
  const carried = goOnIn(writing);
  now.isPlaced = true;

  now.tell();
  now.tell();

  expect(carried.element.className).toContain('writing-field');
  expect(carried.layOver).toHaveBeenCalledTimes(1);
  expect(layOver).toHaveBeenCalledTimes(2);
});

it.each([
  ['the font there already', () => canvas(true).writing],
  ['a text the canvas does not draw', () => null],
])('BRD-03 AK1: with %s should lay the first sentence over the board at once', (_case, on) => {
  const carried = goOnIn(on());

  expect(carried.layOver).toHaveBeenCalledTimes(1);
});
