import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { expect, it, vi, type Mock } from 'vitest';
import { followCaret } from './caret-plugin';
import { docFrom, plainContent } from './editor-schema';
import { elementOn } from './test-support/editor-page';

const beginning = 1;
const end = 5;

interface Opened {
  readonly view: {
    state: EditorState;
    readonly dispatch: Mock<(transaction: Transaction) => void>;
  };
  readonly report: () => void;
  readonly close: () => void;
  /** The page tells about the caret only later. */
  readonly press: (key: string, caret: CaretPlace, held?: Partial<typeof unheld>) => void;
  readonly focus: () => void;
  readonly move: (caret: number) => void;
}

interface CaretPlace {
  anchor: number;
  head: number;
}

const unheld = {
  ...{ metaKey: false, ctrlKey: false, altKey: false, shiftKey: false },
  ...{ code: '', isComposing: false, getModifierState: () => false },
};

function viewOn(page: { shown: CaretPlace; listeners: Map<unknown, () => void> }) {
  const doc = docFrom(plainContent('Last'));
  const view = {
    dom: elementOn({ hasFocus: () => true, shown: () => page.shown, listeners: page.listeners }),
    composing: false,
    posAtDOM: (_node: unknown, offset: number) => offset,
    state: EditorState.create({ doc, selection: TextSelection.create(doc, end) }),
    dispatch: vi.fn((transaction: Transaction) => {
      view.state = view.state.apply(transaction);
    }),
  };
  return view;
}

/** An editor with the caret at the end of its text. Only the page around it is missing. */
function open(): Opened {
  const { pressed, focused, follow } = followCaret<object>();
  const page = { shown: { anchor: end, head: end }, listeners: new Map<unknown, () => void>() };
  const view = viewOn(page);
  const running = follow(view);
  const report = (): void => {
    for (const listener of page.listeners.values()) listener();
  };
  return {
    view,
    report,
    close: running.destroy,
    press: (key, caret, held = {}) => {
      pressed(view, { key, ...unheld, ...held });
      page.shown = caret;
    },
    focus: focused,
    move: (caret) => {
      page.shown = { anchor: caret, head: caret };
      report();
    },
  };
}

it.each([
  ['Home', {}],
  ['ArrowLeft', { metaKey: true }],
  ['ArrowLeft', {}],
])('OBJ-04 AK14: with %s leading to the beginning should keep the caret there', (key, held) => {
  const { press, report, view } = open();
  press(key, { anchor: beginning, head: beginning }, held);

  report();

  expect(view.state.selection.eq(TextSelection.create(view.state.doc, beginning))).toBe(true);
});

it('OBJ-04 AK14: with the next key pressed before the page has reported should know the beginning', () => {
  const { press, view } = open();
  press('Home', { anchor: beginning, head: beginning });

  press('A', { anchor: beginning, head: beginning });

  expect(view.state.selection.head).toBe(beginning);
});

it('with the caret put to the beginning without a key should leave it to the editor', () => {
  const { move, view } = open();

  move(beginning);

  expect(view.dispatch).not.toHaveBeenCalled();
});

it('with the focus back after a key that led nowhere should leave the caret to the editor', () => {
  const { focus, move, press, view } = open();
  press('ArrowRight', { anchor: end, head: end });
  focus();

  move(beginning);

  expect(view.dispatch).not.toHaveBeenCalled();
});

it.each([
  ['another place', { anchor: 3, head: 3 }],
  ['text marked up to the beginning', { anchor: end, head: beginning }],
])('with a key leading to %s should leave it to the editor', (_case, caret) => {
  const { press, report, view } = open();
  press('Home', caret);

  report();

  expect(view.dispatch).not.toHaveBeenCalled();
});

it('with a character deleted should leave the caret to the editor', () => {
  const { press, report, view } = open();
  press('Backspace', { anchor: beginning, head: beginning });

  report();

  expect(view.dispatch).not.toHaveBeenCalled();
});

it('with the field closed should no longer follow the page', () => {
  const { close, press, report, view } = open();
  press('Home', { anchor: beginning, head: beginning });
  close();

  report();

  expect(view.dispatch).not.toHaveBeenCalled();
});
