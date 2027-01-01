import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { expect, it } from 'vitest';
import { contentOf, docFrom, plainContent } from './editor-schema';
import { listRules } from './list-rules';

/** A line with a dash, once somebody has typed a space after it. */
function lineAfterDash({ isOffered }: { isOffered: boolean }) {
  const plugin = listRules(
    () => isOffered,
    () => undefined,
  );
  const doc = docFrom(plainContent('-'));
  const view = {
    composing: false,
    state: EditorState.create({ doc, plugins: [plugin], selection: TextSelection.atEnd(doc) }),
    dispatch: (transaction: Transaction) => {
      view.state = view.state.apply(transaction);
    },
  };
  const { from, to } = view.state.selection;
  const type: unknown = Reflect.get(plugin.props, 'handleTextInput');
  if (typeof type !== 'function') throw new Error('These rules hear nothing');
  Reflect.apply(type, plugin, [view, from, to, ' ']);
  return contentOf(view.state.doc).content[0];
}

it('OBJ-01 AK3: with a dash and a space should make the line a list', () => {
  const list = { list: 'bullet', level: 0 };

  expect(lineAfterDash({ isOffered: true })).toEqual({ type: 'paragraph', attrs: list });
});

it('with a text that offers no lists should leave the dash to the person', () => {
  expect(lineAfterDash({ isOffered: false })).toEqual(plainContent('-').content[0]);
});
