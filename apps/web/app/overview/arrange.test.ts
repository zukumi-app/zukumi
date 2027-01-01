import type { BoardSummary } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { latestOf, needsList } from './arrange';
import { board } from './test-support/board-lists';

const visitedAt = '2026-12-23T10:00:00Z';
const [tools, garden] = [board('tools', { visitedAt }), board('garden', { visitedAt })];
const untouched = board('new', { visitedAt, isUntouched: true });

it.each<[string, BoardSummary[], BoardSummary | undefined]>([
  ['visited boards', [tools, garden], tools],
  ['an untouched board opened last', [untouched, garden], garden],
  ['only untouched boards', [untouched], undefined],
  ['boards that were never opened', [board('other')], undefined],
])('BRD-01 AK1: with %s should know the one to go on with', (_, visited, expected) => {
  expect(latestOf(visited)).toBe(expected);
});

it.each([
  { visited: [tools], isAbove: true, isPicking: false, expected: false },
  { visited: [tools], isAbove: true, isPicking: true, expected: true },
  { visited: [tools], isAbove: false, isPicking: false, expected: true },
  { visited: [tools, garden], isAbove: true, isPicking: false, expected: true },
])(
  'BRD-04 AK4: with $visited.length boards, the latest above ($isAbove) and picking ($isPicking) should show the list: $expected',
  ({ visited, isAbove, isPicking, expected }) => {
    expect(needsList(visited, isAbove, isPicking)).toBe(expected);
  },
);
