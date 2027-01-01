import type { TextFrame, TextLine, WritingSession } from '@zukumi/engine';
import { EditorState, type Transaction } from 'prosemirror-state';
import type { Decoration } from 'prosemirror-view';
import { expect, it, vi } from 'vitest';
import { docFrom, plainContent } from './editor-schema';
import { linesFor, linesKey } from './line-plugin';
import { attributesOf } from './test-support/decorations';
import { frameOf } from './test-support';

const words = 'Ladder is back, garden open';

const line = (start: number, next: number, inset: number): TextLine => {
  const look = { start, end: next, face: 'regular', color: null, href: null } as const;
  return {
    ...{ paragraph: 0, start, end: next, next, hyphen: false, direction: 'ltr', inset, width: 0 },
    ...{ top: 0, height: 26, fontSize: 20 },
    pictures: [],
    parts: [
      {
        ...{ start, end: next, isPicture: false, inset: 0, width: 0 },
        look: { ...look, underline: false, strike: false },
      },
    ],
    marker: null,
  };
};

const frame = (width: number, ...lines: TextLine[]): TextFrame =>
  frameOf({ width, fontSize: 20, lines });

const wide = frame(268, line(0, 16, 40), line(16, 27, 70));
const square = frame(168, line(0, 7, 55), line(7, 16, 45), line(16, 27, 25));

/** An editor with the real plugin. Only the page and the canvas around it are missing. */
function open({ composing = false } = {}) {
  let current = wide;
  let tell: ((next: TextFrame) => void) | null = null;
  const writing: WritingSession = {
    start: () => undefined,
    end: () => undefined,
    get frame() {
      return current;
    },
    isPlaced: true,
    setContent: vi.fn(() => current),
    onFrame: (listener: (next: TextFrame) => void) => {
      tell = listener;
      return () => {
        tell = null;
      };
    },
  };
  const { plugin, follow } = linesFor(writing, false);
  const doc = docFrom(plainContent(words));
  const view = {
    composing,
    state: EditorState.create({ doc, plugins: [plugin] }),
    dispatch: vi.fn((transaction: Transaction) => {
      view.state = view.state.apply(transaction);
    }),
  };
  const running = follow(view);
  return {
    view,
    close: running.destroy,
    changeFrame: (next: TextFrame) => {
      current = next;
      tell?.(next);
    },
    /** Where each line begins, and how far from the side. */
    shownLines: () =>
      (linesKey.getState(view.state)?.decorations.find() ?? []).flatMap((found: Decoration) => {
        const attrs = attributesOf(found);
        return attrs['class'] === undefined
          ? []
          : [[found.from - 1, Number.parseFloat(attrs['style']?.split(':')[1] ?? '')]];
      }),
  };
}

it('NOT-02 AK1: with a wide note made square and back should break its text anew each time', () => {
  const { changeFrame, shownLines } = open();

  changeFrame(square);
  const narrow = shownLines();
  changeFrame(wide);

  expect(narrow).toEqual([
    [0, 55],
    [7, 45],
    [16, 25],
  ]);
  expect(shownLines()).toEqual([
    [0, 40],
    [16, 70],
  ]);
});

it('NOT-02 AK1: with the same breaks in another width should move the lines to their new place', () => {
  const { changeFrame, shownLines } = open();

  changeFrame(frame(300, line(0, 16, 56), line(16, 27, 86)));

  expect(shownLines()).toEqual([
    [0, 56],
    [16, 86],
  ]);
});

it('with only the camera moved should leave the text of the field alone', () => {
  const { changeFrame, view } = open();

  changeFrame({ ...wide, lines: [...wide.lines] });

  expect(view.dispatch).not.toHaveBeenCalled();
});

it('OBJ-01 AK1: with an input method composing should break the lines only when it has finished', () => {
  const { changeFrame, shownLines, view } = open({ composing: true });

  changeFrame(square);
  expect(view.dispatch).not.toHaveBeenCalled();
  view.composing = false;
  view.dispatch(view.state.tr.setMeta(linesKey, 'composed'));

  expect(shownLines()).toHaveLength(3);
});

it('with the field closed should not react to the board any more', () => {
  const { changeFrame, close, view } = open();
  close();

  changeFrame(square);

  expect(view.dispatch).not.toHaveBeenCalled();
});
