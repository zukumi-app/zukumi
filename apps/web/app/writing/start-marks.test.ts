import { EditorState, TextSelection } from 'prosemirror-state';
import { expect, it } from 'vitest';
import { contentOf, docFrom, plainContent } from './editor-schema';
import { startingWith, startMarksPlugin } from './start-marks';
import { commanded } from './text-commands';

const bold = { type: 'bold' } as const;
const italic = { type: 'italic' } as const;

function opened(text: string): EditorState {
  const plugins = [startMarksPlugin([bold])];
  const state = EditorState.create({ doc: docFrom(plainContent(text)), plugins });
  return state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
}
const typed = (state: EditorState) =>
  contentOf(state.apply(state.tr.insertText('Oak')).doc).content[0]?.content;

it('OBJ-08 AK7: with an empty text should give the first characters the look', () => {
  expect(typed(opened(''))).toEqual([{ type: 'text', text: 'Oak', marks: [bold] }]);
});

it('OBJ-08 AK7: with the look turned off before the first character should leave it off', () => {
  const state = opened('');
  const plain = state.apply(commanded(state, bold) ?? state.tr);

  expect(typed(plain)).toEqual([{ type: 'text', text: 'Oak' }]);
});

it('OBJ-08 AK7: with another look given by somebody else should begin with that one', () => {
  const state = opened('');
  const changed = state.apply(startingWith(state, [italic]) ?? state.tr);

  expect(typed(changed)).toEqual([{ type: 'text', text: 'Oak', marks: [italic] }]);
});

it('OBJ-08 AK7: with an own choice made before should keep it when somebody else changes the look', () => {
  const state = opened('');
  const plain = state.apply(commanded(state, bold) ?? state.tr);
  const changed = plain.apply(startingWith(plain, [italic]) ?? plain.tr);

  expect(typed(changed)).toEqual([{ type: 'text', text: 'Oak' }]);
});

it('OBJ-08 AK7: with text that is there should go on like that text', () => {
  expect(typed(opened('Wood'))).toEqual([{ type: 'text', text: 'WoodOak' }]);
});
