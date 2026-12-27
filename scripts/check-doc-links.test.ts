import { expect, it } from 'vitest';
import { findBrokenLinks } from './check-doc-links.ts';

const files: Readonly<Record<string, string>> = {
  'docs/target.md': '# Übersicht & Ziele\n\n## Regeln\n\n## Regeln\n\n```\n# Kein Titel\n```\n',
};

function check(text: string): string[] {
  return findBrokenLinks('docs/a/page.md', {
    read: (path) => (path === 'docs/a/page.md' ? text : (files[path] ?? null)),
  });
}

it.each([
  ['a missing file', '[x](../gone.md)', 'missing file "../gone.md"'],
  ['a missing heading', '[x](../target.md#ziele)', 'missing heading "../target.md#ziele"'],
  ['a missing heading of its own', '[x](#gone)', 'missing heading "#gone"'],
  ['a heading inside a code block', '[x](../target.md#kein-titel)', 'missing heading'],
])('with a link to %s should report it', (_case, text, finding) => {
  expect(check(text)).toEqual([expect.stringContaining(finding)]);
});

it.each([
  '[x](../target.md)',
  '[x](../target.md#übersicht--ziele)',
  '[x](../target.md#regeln-1)',
  '[x](https://example.org/gone)',
  '```\n[x](../gone.md)\n```',
])('with "%s" should report nothing', (text) => {
  expect(check(text)).toEqual([]);
});
