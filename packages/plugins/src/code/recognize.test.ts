import { expect, it } from 'vitest';
import { languageNamed, languageOf } from './recognize.ts';

it.each([
  ['html', '<!doctype html>\n<p>for this and that</p>'],
  ['html', '<a href="b">c</a>'],
  ['json', '{\n  "a": 1\n}'],
  ['json', '[{ "a": 1 }]'],
  ['sql', '-- All of them\nSELECT text\nFROM note'],
  ['sql', 'with a as (select 1) select * from a'],
  ['sql', 'create table note (id uuid)'],
  ['python', 'import os'],
  ['python', 'from a.b import c, d'],
  ['python', '# All of them\nnotes = []\nfor note in notes:\n    print(note)'],
  ['css', '/* A sheet */\n.note > a:hover {\n  color: red;\n}'],
  ['css', '@media print { a { color: red } }'],
  ['shell', '#!/bin/bash\nls'],
  ['shell', '# All of them\nnpm install'],
  ['shell', '$ docker compose up'],
  ['shell', 'NAME=a npm start'],
  ['typescript', "import { a } from 'b';"],
  ['typescript', 'interface Note { text: string }'],
  ['typescript', 'return { a: 1 };'],
  ['typescript', 'const a = {\n  b: 1,\n};'],
  ['typescript', 'await sql`\n  select text from note\n`;'],
  ['typescript', 'for (const a of b) {\n  c(a);\n}'],
])('should recognize %s in %j', (language, text) => {
  expect(languageOf(text)).toBe(language);
});

it.each([
  ['TypeScript', 'typescript'],
  ['py', 'python'],
  ['rust', null],
  ['', null],
])('with a program named %j should know its language: %s', (name, expected) => {
  expect(languageNamed(name)).toBe(expected);
});
