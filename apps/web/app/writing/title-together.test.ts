import { emptyTextField, type TextField } from '@zukumi/model';
import { textUpdateFrom, yjsTextMerger } from '@zukumi/model/text';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { expect, it } from 'vitest';
import { docFrom, plainContent } from './editor-schema';
import { oneLinePlugin } from './one-line-plugin';
import { followShared, sharedTextPlugin } from './shared-text-plugin';
import { WritingDocument } from './writing-document';

const empty = emptyTextField('00000000-0000-4000-8000-000000000001');

function savedTitle(text: string): TextField {
  const merging = yjsTextMerger.begin().open(empty);
  merging.add(textUpdateFrom(plainContent(text), empty));
  const result = merging.finish();
  if (!result.ok) throw new Error('The text was refused');
  return result.field;
}

/** Somebody with the title open and the caret at its end. */
function writer(field: TextField) {
  const place = { object: 'frame', field: 'text' };
  const document = new WritingDocument(place, field, 'phase', () => undefined);
  const plugins = [sharedTextPlugin(document.fragment, true), oneLinePlugin()];
  let state = EditorState.create({ doc: docFrom(document.content), plugins });
  const dispatch = (transaction: Transaction): void => {
    const before = state;
    state = before.apply(transaction);
    following.update(before);
  };
  const view = {
    composing: false,
    hasFocus: false,
    shown: () => null,
    get state() {
      return state;
    },
    dispatch,
  };
  const following = followShared(document.fragment, view, true);
  dispatch(state.tr.setSelection(TextSelection.atEnd(state.doc)));
  return {
    document,
    type: (text: string) => {
      dispatch(state.tr.insertText(text));
    },
    text: () => state.doc.textBetween(0, state.doc.content.size, '\n'),
  };
}

it('OBJ-05 AK5: with two people writing in an older title at once should keep every word once', () => {
  const field = savedTitle('Plan\nFriday\nnoon');
  const [one, other] = [writer(field), writer(field)];

  one.type('!');
  other.type('?');
  const tail = [one, other].flatMap(({ document }) => document.takeUpdate() ?? []);
  for (const { document } of [one, other]) document.receive({ ...field, tail });

  expect(one.text()).toBe(other.text());
  expect(
    one
      .text()
      .match(/\w+|[!?]/g)
      ?.toSorted(),
  ).toEqual(['!', '?', 'Friday', 'Plan', 'noon']);
});
