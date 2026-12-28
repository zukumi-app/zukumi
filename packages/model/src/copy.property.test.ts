import { expect, it, vi } from 'vitest';
import type { Id } from './base.ts';
import type { BoardObject } from './objects.ts';
import { contentsOf, expectNoLooseEnds, restored } from './test-support/restoring.ts';
import { holds } from './test-support/world.ts';
import { followEntries } from './text/entries.ts';

vi.setConfig({ testTimeout: 60_000 });

it('SVE-03 AK2: with any course of events should lead back to what the board was then', async () => {
  await holds(({ board }) => {
    const { epoch } = board.state;
    const start = { epoch, seq: 0, objects: new Map<Id, BoardObject>() };
    const past = followEntries(start, board.entries.slice(0, Math.floor(board.entries.length / 2)));

    const { state } = restored(board.state, [...past.objects.values()]);

    expect(contentsOf(state.objects.values())).toEqual(contentsOf(past.objects.values()));
    expectNoLooseEnds(state.objects);
  });
});
