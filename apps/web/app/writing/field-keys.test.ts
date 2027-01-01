import { EditorState, TextSelection } from 'prosemirror-state';
import { expect, it } from 'vitest';
import { docFrom, plainContent } from './editor-schema';
import { changesLevel } from './field-keys';
import { commanded } from './text-commands';

function listed(): EditorState {
  const state = EditorState.create({ doc: docFrom(plainContent('Oak')) });
  const chosen = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
  return chosen.apply(commanded(chosen, { type: 'list', list: 'bullet' }) ?? chosen.tr);
}

it('OBJ-04 AK8: with Tab in a list should change the level', () => {
  expect(changesLevel(listed(), 'next_right', true)).toBe(true);
  expect(changesLevel(listed(), 'previous', true)).toBe(true);
});

it('OBJ-05 AK5: with Tab in an older title that holds a list should lead on', () => {
  expect(changesLevel(listed(), 'next_right', false)).toBe(false);
});
