import { limits } from '@zukumi/model';
import { EditorState } from 'prosemirror-state';
import { expect, it, vi } from 'vitest';
import { docFrom, plainContent } from './editor-schema';
import { pastedAsSigns } from './pasting';
import { limitPlugin, stateAfter } from './text-limit';

function setUp(text: string) {
  const state = EditorState.create({ doc: docFrom(plainContent(text)), plugins: [limitPlugin()] });
  const onFull = vi.fn<() => void>();
  return { state, onFull };
}

const most = limits.textCharactersWhileWriting;

it('with characters that have no room should say so and leave the text as it is', () => {
  const { state, onFull } = setUp('a'.repeat(most));

  const after = stateAfter(state, state.tr.insertText('b', 1), onFull);

  expect(after.doc).toEqual(state.doc);
  expect(onFull).toHaveBeenCalledOnce();
});

it('with pasted columns that only have no room once they stand apart should say so, too', () => {
  const { state, onFull } = setUp('');
  const columns = 'a\t'.repeat(most / 4);

  const pasted = pastedAsSigns(state, { plain: columns, formatted: null }) ?? state.tr;
  const after = stateAfter(state, pasted, onFull);

  expect(columns.length).toBeLessThan(most);
  expect(after.doc).toEqual(state.doc);
  expect(onFull).toHaveBeenCalledOnce();
});

it('with a text that others have made too long should still take characters away', () => {
  const { state, onFull } = setUp('a'.repeat(most + 5));

  const after = stateAfter(state, state.tr.delete(1, 3), onFull);

  expect(after.doc.textContent).toHaveLength(most + 3);
  expect(onFull).not.toHaveBeenCalled();
});
