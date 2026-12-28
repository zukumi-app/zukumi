import { expect, it } from 'vitest';
import { findRawColors } from './check-raw-values.ts';

it.each([
  'color: #17383C;',
  'color: #fff;',
  'background: rgba(0, 0, 0, 0.4);',
  'fill: oklch(60% 0.1 20)',
])('with the raw colour in "%s" should report its line', (declaration) => {
  const findings = findRawColors('a.vue', `<style>\n${declaration}\n</style>`);

  expect(findings).toHaveLength(1);
  expect(findings[0]).toContain('a.vue:2');
});

it.each(['color: var(--zk-color-ink);', 'href="#decade-list"', "import x from '#imports';"])(
  'with "%s" should report nothing',
  (line) => {
    expect(findRawColors('a.vue', line)).toEqual([]);
  },
);
