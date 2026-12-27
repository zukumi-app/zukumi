import { expect, it } from 'vitest';
import { findCircles, findExceededBudget, scriptSize } from './check-bundle-size.ts';

const manifest = {
  entry: { file: 'entry.js', isEntry: true, imports: ['shared'] },
  shared: { file: 'shared.js', imports: ['entry'] },
  'pages/index.vue': { file: 'index.js', imports: ['shared', 'style'] },
  'pages/other.vue': { file: 'other.js' },
  style: { file: 'index.css' },
};
const sizes: Readonly<Record<string, number>> = {
  'entry.js': 100,
  'shared.js': 20,
  'index.js': 3,
  'other.js': 5000,
  'index.css': 5000,
};

it('Q-08: with shared and circular imports should count every needed script once', () => {
  const size = scriptSize(manifest, ['pages/index.vue'], (file) => sizes[file] ?? Number.NaN);

  expect(size).toBe(123);
});

it('Q-08: with a file named for what it holds should find it', () => {
  const named = { ...manifest, _other: { file: 'other.js', name: 'texts' } };

  const size = scriptSize(named, ['texts'], (file) => sizes[file] ?? Number.NaN);

  expect(size).toBe(5120);
});

it('Q-08: with a page that the build does not know should fail', () => {
  expect(() => scriptSize(manifest, ['pages/gone.vue'], () => 1)).toThrow('pages/gone.vue');
});

it('Q-08: with more than the budget should report page and size', () => {
  expect(findExceededBudget('overview', 200_100, 200)).toEqual([
    'overview: 200.1 KB, allowed are 200 KB',
  ]);
});

it('Q-08: with exactly the budget should report nothing', () => {
  expect(findExceededBudget('overview', 200_000, 200)).toEqual([]);
});

it('with two files that import each other should name both', () => {
  expect(findCircles(manifest)).toEqual(['entry -> shared -> entry']);
});
