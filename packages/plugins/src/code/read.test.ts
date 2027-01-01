import { expect, it } from 'vitest';
import type { Language } from '../plugin.ts';
import { read } from './read.ts';

/** What people get to see, in short: <keyword:if> is a word with the colour of a keyword. */
function shown(text: string, language?: Language): string {
  return read(text, language)
    .flatMap((block) => (block.type === 'code' ? block.lines : []))
    .map((line) =>
      line
        .map(({ start, end, marks: [mark] = [] }) => [mark, text.slice(start, end)])
        .map(([mark, part = '']) => (mark === undefined ? part : `<${mark}:${part}>`))
        .join(''),
    )
    .join('\n');
}

it.each([
  ['const a = 1.5;', '<keyword:const> a = <number:1.5>;'],
  ['counts.get(note) // it', 'counts.<name:get>(note) <comment:// it>'],
  ["map.delete({ type: 'if' })", "map.<name:delete>({ type: <string:'if'> })"],
  ['switch (a) { default: }', '<keyword:switch> (a) { <keyword:default>: }'],
  ['[...new Set()]', '[...<keyword:new> <name:Set>()]'],
  ['iffy größe(ofen)', 'iffy <name:größe>(ofen)'],
  ['`a\nb` + 1', '<string:`a>\n<string:b`> + <number:1>'],
  ["'open\nif", "<string:'open>\n<keyword:if>"],
  ['/* open\nif', '<comment:/* open>\n<comment:if>'],
])('with the TypeScript %j should show %s', (text, expected) => {
  expect(shown(text, 'typescript')).toBe(expected);
});

it.each([
  ['{ "if": [true, "x", -1.5] }', '{ <name:"if">: [<keyword:true>, <string:"x">, <number:-1.5>] }'],
  ['"a \\" b": 1 // it', '<name:"a \\" b">: <number:1> <comment:// it>'],
])('with the JSON %j should show %s', (text, expected) => {
  expect(shown(text, 'json')).toBe(expected);
});

it.each([
  ['<a class="b">it\'s 1</a>', '<<keyword:a> <name:class>=<string:"b">>it\'s 1</<keyword:a>>'],
  ['<!-- a\nb --> c', '<comment:<!-- a>\n<comment:b -->> c'],
])('with the HTML %j should show %s', (text, expected) => {
  expect(shown(text, 'html')).toBe(expected);
});

it.each([
  [
    'a:hover { color: #fff; margin: 0 -4px }',
    'a:hover { <name:color>: <number:#fff>; <name:margin>: <number:0> <number:-4px> }',
  ],
  ['@media print /* it */', '<keyword:@media> print <comment:/* it */>'],
  ['color: var(--ink) !important', '<name:color>: <name:var>(--ink) <keyword:!important>'],
])('with the CSS %j should show %s', (text, expected) => {
  expect(shown(text, 'css')).toBe(expected);
});

it.each([
  [
    'SELECT count(*) from note -- it',
    '<keyword:SELECT> <name:count>(*) <keyword:from> note <comment:-- it>',
  ],
  ["text = 'it''s' or 1", "text = <string:'it''s'> <keyword:or> <number:1>"],
])('with the SQL %j should show %s', (text, expected) => {
  expect(shown(text, 'sql')).toBe(expected);
});

it.each([
  ['def a(b): # it', '<keyword:def> <name:a>(b): <comment:# it>'],
  ['@app.get("/a")', '<name:@app.get>(<string:"/a">)'],
  ['f"{a}" """b\nc"""', '<string:f"{a}"> <string:"""b>\n<string:c""">'],
])('with the Python %j should show %s', (text, expected) => {
  expect(shown(text, 'python')).toBe(expected);
});

it.each([
  ['npm i --if-present a#b # it', 'npm i <name:--if-present> a#b <comment:# it>'],
  ['if echo "$A" $B; then', '<keyword:if> echo <string:"$A"> <name:$B>; <keyword:then>'],
])('with the shell command %j should show %s', (text, expected) => {
  expect(shown(text, 'shell')).toBe(expected);
});

it.each([
  ['', ''],
  ['\n\n', '\n\n'],
  ['  a\n\n\tb ', '  a\n\n\tb '],
])('with the spaces and empty lines in %j should keep them', (text, expected) => {
  expect(shown(text)).toBe(expected);
});

it('without a choice should find out the language', () => {
  expect(shown('for a in b:\n  pass # it')).toBe(
    '<keyword:for> a <keyword:in> b:\n  <keyword:pass> <comment:# it>',
  );
});
