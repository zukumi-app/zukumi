import { afterEach, expect, it, vi } from 'vitest';
import { readingMs } from '@zukumi/model/service';
import { askingPairs, elsewhere, place, readInTurns, secret } from './support/hidden-rounds.ts';
import { Scene } from './support/scene.ts';
import { shapesOf } from './support/shapes.ts';
import type { Heard } from './support/traces.ts';

let scene: Scene | undefined;

afterEach(async () => {
  await scene?.close();
  scene = undefined;
});

/** What people are reported to do, whoever it is and whichever way it comes. */
function doingsIn(heard: readonly Heard[]): string[] {
  const doings = shapesOf(heard).flatMap((shape) => shape.split('.presence.')[1] ?? []);
  return [...new Set(doings)].toSorted();
}

it.each(askingPairs)(
  'WRK-04 AK5, ZUS-12 AK4: until Incognito has ended should tell $who that nobody does anything',
  async ({ readers }) => {
    scene = await Scene.create(readers);
    const moving = { objects: [scene.openNote], dx: 5, dy: 5 };
    const busy = { laser: true as const, moving };
    const writer = await scene.startRound({ names: 'anonymous', others: 'count', where: 'board' });
    await writer.newNote(place).write(secret);

    writer.act(elsewhere, scene.openNote, busy);
    await scene.moveModerator(elsewhere);
    await readInTurns(scene);
    const endsAt = (await scene.reveal()) + readingMs;
    writer.act(elsewhere, scene.openNote, busy);
    await scene.untilIncognitoEnds();
    // A server on a busy machine may notice the end a little later.
    await vi.waitUntil(
      () => {
        if (scene === undefined) return false;
        writer.act(elsewhere, scene.openNote, busy);
        return scene.heardSince(endsAt).some(({ text }) => text.includes('"laser":true'));
      },
      { timeout: 10_000, interval: 200 },
    );
    await readInTurns(scene);

    const [before, after] = [true, false].map((isBefore) =>
      doingsIn(scene?.heard.filter(({ at }) => at < endsAt === isBefore) ?? []),
    );
    expect(before).toEqual(['moving null', 'pointer null', 'selection[] 0', 'writing null']);
    // Everything is back, so the test would notice it.
    expect(after).toEqual(
      expect.arrayContaining(['laser true', 'moving.dx 5', 'pointer.x 500', 'selection[] 1']),
    );
  },
);
