import { EditorState } from 'prosemirror-state';
import { expect, it } from 'vitest';
import { docFrom, plainContent } from './editor-schema';
import { placeCaret } from './field-caret';
import type { Caret } from './text-field-contract';

/** The text with a sign for the caret. */
function placed(text: string, caret: Caret): string {
  let state = EditorState.create({ doc: docFrom(plainContent(text)) });
  const editor = {
    get state() {
      return state;
    },
    dispatch: (transaction: typeof state.tr) => {
      state = state.apply(transaction);
    },
    posAtCoords: () => null,
  };
  placeCaret(editor, { getBoundingClientRect: () => new DOMRect() }, caret);
  const { doc, selection } = state;
  const [before, after] = [
    doc.textBetween(0, selection.from, '\n'),
    doc.textBetween(selection.from, doc.content.size, '\n'),
  ];
  return `${before}^${after}`;
}

it.each<[string, Caret, string]>([
  ['the start', 'start', '^One\n\nTwo'],
  ['the end', 'end', 'One\n\nTwo^'],
  ['a place in the first paragraph', { paragraph: 0, at: 1 }, 'O^ne\n\nTwo'],
  ['a place behind an empty paragraph', { paragraph: 2, at: 2 }, 'One\n\nTw^o'],
  ['more characters than others have left', { paragraph: 0, at: 9 }, 'One^\n\nTwo'],
  ['a paragraph that others have deleted', { paragraph: 7, at: 0 }, 'One\n\nTwo^'],
])('with %s should put the caret there', (_, caret, expected) => {
  expect(placed('One\n\nTwo', caret)).toBe(expected);
});
