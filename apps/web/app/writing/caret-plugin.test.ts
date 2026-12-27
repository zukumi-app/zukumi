import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { expect, it, vi } from 'vitest';
import { caretPlugin } from './caret-plugin';
import { docFrom, plainContent } from './editor-schema';

const beginning = 1;
const end = 5;

/** An editor with the caret at the end of its text. Only the page around it is missing. */
function open() {
  const plugin = caretPlugin();
  const listeners = new Set<() => void>();
  const node = {};
  const shown = { anchor: end, head: end };
  const dom = {
    contains: (other: unknown) => other === node,
    ownerDocument: {
      get activeElement() {
        return dom;
      },
      defaultView: {
        addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
      },
      getSelection: () => ({
        anchorNode: node,
        anchorOffset: shown.anchor,
        focusNode: node,
        focusOffset: shown.head,
      }),
    },
  };
  const doc = docFrom(plainContent('Last'));
  const view = {
    dom,
    composing: false,
    posAtDOM: (_node: unknown, offset: number) => offset,
    state: EditorState.create({ doc, selection: TextSelection.create(doc, end) }),
    dispatch: vi.fn((transaction: Transaction) => {
      view.state = view.state.apply(transaction);
    }),
  };
  const editor = view as unknown as EditorView;
  const running = plugin.spec.view?.(editor);
  const report = (): void => {
    for (const listener of listeners) listener();
  };
  return {
    view,
    report,
    close: () => running?.destroy?.(),
    /** The page tells about the caret only later. */
    press: (key: string, caret: { anchor: number; head: number }, held = {}) => {
      const event = {
        key,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        ...held,
      };
      plugin.props.handleDOMEvents?.keydown?.call(plugin, editor, event as KeyboardEvent);
      Object.assign(shown, caret);
    },
    focus: () => {
      plugin.props.handleDOMEvents?.focus?.call(plugin, editor, {} as FocusEvent);
    },
    move: (caret: number) => {
      Object.assign(shown, { anchor: caret, head: caret });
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
