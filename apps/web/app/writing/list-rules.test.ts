import { undoInputRule } from 'prosemirror-inputrules';
import { EditorState, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { expect, it, vi } from 'vitest';
import { contentOf, docFrom, plainContent } from './editor-schema';
import { listRules } from './list-rules';

const beforeList = vi.fn();

/** Types a space at the end of the first line, as the browser reports it. */
function withSpace(text: string): EditorState {
  const plugin = listRules(beforeList);
  const doc = docFrom(plainContent(text));
  const caret = 1 + (text.split('\n')[0]?.length ?? 0);
  let state = EditorState.create({
    doc,
    plugins: [plugin],
    selection: TextSelection.create(doc, caret),
  });
  const view = {
    get state() {
      return state;
    },
    composing: false,
    dispatch: (transaction: EditorState['tr']) => {
      state = state.apply(transaction);
    },
  } as unknown as EditorView;
  const isTaken = plugin.props.handleTextInput?.call(plugin, view, caret, caret, ' ', () =>
    state.tr.insertText(' ', caret),
  );
  return isTaken === true ? state : state.apply(state.tr.insertText(' ', caret));
}

it.each([
  ['a hyphen', '-', { list: 'bullet', level: 0 }],
  ['an asterisk', '*', { list: 'bullet', level: 0 }],
  ['a one with a dot', '1.', { list: 'number', level: 0 }],
  ['empty brackets', '[]', { list: 'check', level: 0, checked: false }],
  ['ticked brackets', '[x]', { list: 'check', level: 0, checked: true }],
])('OBJ-01 AK3: with %s and a space ahead of a line should make a list', (_name, sign, attrs) => {
  const { doc } = withSpace(`${sign}\nnext`);

  expect(contentOf(doc).content).toEqual([
    { type: 'paragraph', attrs },
    { type: 'paragraph', content: [{ type: 'text', text: 'next' }] },
  ]);
});

it.each(['a -', '2.', '-a', ''])('with "%s" and a space should only write it', (text) => {
  expect(contentOf(withSpace(text).doc)).toEqual(plainContent(`${text} `));
});

it('with a list nobody wanted should bring back the sign', () => {
  let state = withSpace('-');

  undoInputRule(state, (transaction) => {
    state = state.apply(transaction);
  });

  expect(contentOf(state.doc)).toEqual(plainContent('- '));
});
