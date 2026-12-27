import { expect, test } from '@playwright/test';
import { openPlayground } from '../engine/playground.ts';
import { actions, perform } from './acting.ts';

/**
 * The time per frame while a person works on a full board of notes, shapes and free texts. No part of
 * the gate of a milestone, because on a busy machine it only tells how busy that is.
 */

for (const { count, goal, slow, most95, most } of [
  { count: 5000, goal: 'Q-01', slow: 20, most95: 8, most: Infinity },
  // Only frames are limited here, and no frame is shorter than its computing.
  { count: 10_000, goal: 'Q-02', slow: 35, most95: 35, most: 100 },
]) {
  test(`${goal}: with ${String(count)} objects should compute frames quickly on this machine`, async ({
    page,
  }, testInfo) => {
    await openPlayground(page, `bare&count=${String(count)}`);
    const results = await perform(page, actions, slow);

    testInfo.annotations.push({ type: 'frames', description: JSON.stringify(results) });
    expect(results).toHaveLength(actions.length);
    // Only the computing time is a property of the engine. The rate also depends on the browser build.
    expect(
      results.filter(
        ({ computing95, computingMost }) => computing95 > most95 || computingMost > most,
      ),
    ).toEqual([]);
  });
}
