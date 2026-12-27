import { limits } from '@zukumi/model';
import { expect, it } from 'vitest';
import { countNotes, linesOf, noteRows } from './note-rows';

it('NOT-06 AK1: with a list should make one text of each line', () => {
  expect(linesOf('First\r\nSecond\nThird')).toEqual(['First', 'Second', 'Third']);
});

it('NOT-06 AK3: with empty lines should leave them out', () => {
  expect(linesOf('First\n\n   \nSecond\n')).toEqual(['First', 'Second']);
});

it.each([
  ['- Bread', 'Bread'],
  ['  • Bread', 'Bread'],
  ['12. Bread', 'Bread'],
  ['3) Bread', 'Bread'],
  ['- [x] Bread', 'Bread'],
  ['2026 was good', '2026 was good'],
  ['-5 degrees', '-5 degrees'],
  ['3.5 litres', '3.5 litres'],
])('NOT-06 AK1: with the line "%s" should keep "%s"', (line, text) => {
  expect(linesOf(line)).toEqual([text]);
});

it('NOT-06 AK1: with a line longer than a note can hold should lose nothing', () => {
  const line = 'a'.repeat(limits.textCharactersWhileWriting + 5);

  expect(linesOf(line).join('')).toBe(line);
});

it('NOT-06 AK1: with more lines than fit into a row should begin another one', () => {
  expect(noteRows('1\n2\n3\n4\n5\n6\n7').map(({ length }) => length)).toEqual([6, 1]);
});

it('NOT-06 AK1: with a table should keep its rows and columns', () => {
  const rows = noteRows('Name\tTask\r\nMira\t\r\n\t\r\nPia\tDraw\r\n');

  expect(rows).toEqual([
    ['Name', 'Task'],
    ['Mira', ''],
    ['Pia', 'Draw'],
  ]);
  expect(countNotes(rows)).toBe(5);
});

it('NOT-06 AK1: with quoted cells should read breaks and quotes as part of the text', () => {
  expect(noteRows('"One\nTwo"\t"Say ""yes"""')).toEqual([['One\nTwo', 'Say "yes"']]);
});

it('NOT-06 AK1: with a quote within a cell should take it as it is', () => {
  expect(noteRows('"One" of two\tb')).toEqual([['"One" of two', 'b']]);
});

it('with nothing should make nothing', () => {
  expect(noteRows('')).toEqual([]);
});
