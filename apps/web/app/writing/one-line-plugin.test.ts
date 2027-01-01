import type { RichText } from '@zukumi/model';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { expect, it } from 'vitest';
import { contentOf, docFrom, plainContent } from './editor-schema';
import { linesKey } from './line-plugin';
import { oneLinePlugin, pastedInTitle } from './one-line-plugin';
import { pasted } from './pasting';
import { commanded, splitLine } from './text-commands';

const list = { attrs: { list: 'number', level: 0 } } as const;
const listed: RichText = {
  type: 'doc',
  content: ['Wood', 'Glue'].map((text) => ({
    ...{ type: 'paragraph', ...list },
    content: [{ type: 'text', text, marks: [{ type: 'bold' }] }],
  })),
};

/** The title with the caret at its end. */
function title(content: RichText = plainContent('')): EditorState {
  const state = EditorState.create({ doc: docFrom(content), plugins: [oneLinePlugin()] });
  return state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
}
function after(state: EditorState, change: Transaction | null): EditorState {
  if (change === null) throw new Error('Nothing has changed');
  return state.apply(change);
}
const linesOf = ({ doc }: EditorState) =>
  contentOf(doc).content.map(({ attrs, content = [] }) => ({
    attrs,
    text: content.map(({ text }) => text).join(''),
  }));

it('OBJ-05 AK5: with several lines pasted should join them with spaces and leave out empty ones', () => {
  const state = title(plainContent('Buy '));

  const shown = after(state, pasted(state, { plain: 'Wood\n\nGlue\nPaint', formatted: null }));

  expect(linesOf(shown)).toEqual([{ attrs: undefined, text: 'Buy Wood Glue Paint' }]);
  expect(shown.selection.eq(TextSelection.atEnd(shown.doc))).toBe(true);
});

it('OBJ-05 AK5: with a list pasted should keep its words and their look only', () => {
  const state = title();

  const shown = after(state, pasted(state, { plain: '1. Wood\n2. Glue', formatted: listed }));

  expect(linesOf(shown)).toEqual([{ attrs: undefined, text: 'Wood Glue' }]);
  expect(contentOf(shown.doc).content[0]?.content?.[0]?.marks).toEqual([{ type: 'bold' }]);
});

it('OBJ-05 AK5: with an older title of several lines should join them with the next character', () => {
  const state = title(listed);
  expect(linesOf(state)).toHaveLength(2);

  const shown = after(state, state.tr.insertText('!'));

  expect(linesOf(shown)).toEqual([{ attrs: undefined, text: 'Wood Glue!' }]);
});

it('OBJ-05 AK5: with a list or a new line asked for should stay one plain line', () => {
  const state = title(plainContent('Wood'));

  expect(linesOf(after(state, commanded(state, { type: 'list', list: 'bullet' })))).toEqual(
    linesOf(state),
  );
  expect(linesOf(after(state, splitLine(state)))).toEqual(linesOf(state));
});

it('OBJ-05 AK5: with an input method at work in an older title should join the lines once it has finished', () => {
  const state = title(listed);

  const composing = after(state, state.tr.insertText('木').setMeta('composition', 1));
  const composed = after(composing, composing.tr.setMeta(linesKey, 'composed'));

  expect(linesOf(composing)).toHaveLength(2);
  expect(linesOf(composed)).toEqual([{ attrs: undefined, text: 'Wood Glue木' }]);
});

it('OBJ-05 AK5: with several lines copied should bring them into one line before they are pasted', () => {
  const { plain, formatted } = pastedInTitle({ plain: 'Wood\n\nGlue', formatted: listed });

  expect(plain).toBe('Wood Glue');
  expect(formatted?.content).toHaveLength(1);
  expect(formatted?.content[0]).not.toHaveProperty('attrs');
});
