import * as fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import type * as limitsModule from '../limits.ts';
import { limits } from '../limits.ts';
import { emptyTextField, type TextField } from '../rich-text.ts';
import { crafted, firstCharacter, observed, type Place } from '../test-support/crafting.ts';
import { richText, testId } from '../test-support/factories.ts';
import { textUpdateFrom, yjsTextMerger } from './index.ts';

vi.setConfig({ testTimeout: 60_000 });
// A tenth of the real limit, so that small texts reach it and many of them can be tried.
vi.mock('../limits.ts', async (original) => {
  const { limits: real } = await original<typeof limitsModule>();
  return { limits: { ...real, textSteps: 6_000 } };
});

const seed = 20_261_223;
const size = 300;

function merged(field: TextField, update: string): TextField | null {
  const text = yjsTextMerger.begin().open(field);
  if (text.add(update) !== null) return null;
  const result = text.finish();
  return result.ok ? result.field : null;
}

/** Neighbours an item claims: none, characters of the text, or items of the same update. */
const anyNeighbour = fc.record({
  from: fc.constantFrom('none', 'text', 'own', 'last'),
  index: fc.nat(400),
  step: fc.integer({ min: -3, max: 3 }),
});
const anyRun = fc.record({
  left: anyNeighbour,
  right: anyNeighbour,
  count: fc.integer({ min: 1, max: 60 }),
});
const anyUpdate = fc.record({
  session: fc.integer({ min: 2, max: 4_000_000_000 }),
  runs: fc.array(anyRun, { minLength: 1, maxLength: 5 }),
});

interface Neighbour {
  from: string;
  index: number;
  step: number;
}
interface Run {
  left: Neighbour;
  right: Neighbour;
  count: number;
}
interface ClaimingItem extends Run {
  /** Position within its run. */
  index: number;
}

function itemsOf(runs: readonly Run[]): ClaimingItem[] {
  return runs.flatMap((run) =>
    Array.from(Array.from({ length: run.count }).keys(), (index) => ({ ...run, index })),
  );
}

/** Where the items claim to stand. */
function placeAmong(items: readonly ClaimingItem[]): Place {
  return ({ at, own }, position) => {
    const item = items[position];
    if (item === undefined) return { origin: null, rightOrigin: null };
    const claimed = ({ from, index, step }: Neighbour): ReturnType<typeof at> | null => {
      const target = Math.abs(index + item.index * step);
      if (from === 'text') return at(target % size);
      if (position === 0 || from === 'none') return null;
      return own(from === 'last' ? position - 1 : target % position);
    };
    return { origin: claimed(item.left), rightOrigin: claimed(item.right) };
  };
}

it('B19: with any claimed neighbours should never compare more items than allowed', async () => {
  const empty = emptyTextField(testId(1));
  const start = merged(empty, textUpdateFrom(richText('x'.repeat(size)), empty)) ?? empty;
  const first = firstCharacter(start);
  let refused = 0;
  let accepted = 0;
  await fc.assert(
    fc.property(fc.array(anyUpdate, { minLength: 1, maxLength: 6 }), (updates) => {
      let field = start;
      for (const { session, runs } of updates) {
        const items = itemsOf(runs);
        const place = placeAmong(items);
        const current = field;
        const update = crafted(field, items.length, { start: first, session, place });

        const { comparisons, outcome: next } = observed(() => merged(current, update));

        expect(comparisons).toBeLessThanOrEqual(limits.textSteps);
        if (next === null) refused += 1;
        else accepted += 1;
        field = next ?? field;
      }
    }),
    { seed, numRuns: 1_000 },
  );
  // Otherwise the texts would say nothing about the limit.
  expect(Math.min(refused, accepted)).toBeGreaterThan(100);
});
