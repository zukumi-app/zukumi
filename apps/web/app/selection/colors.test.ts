import { expect, it } from 'vitest';
import { fillToken, inkToken, paperInkToken, strokeToken } from './colors';

it('with a colour for text should use darker tones on paper than on the board', () => {
  expect([inkToken('brick'), paperInkToken('brick')]).toEqual(['line-brick', 'note-text-brick']);
  expect([inkToken('ink'), paperInkToken('ink')]).toEqual(['ink', 'note-ink']);
});

it('with no filling and no line should name no colour', () => {
  expect([fillToken('none'), strokeToken('none')]).toEqual([null, null]);
  expect([fillToken('mint'), strokeToken('brick')]).toEqual(['note-mint', 'line-brick']);
});
