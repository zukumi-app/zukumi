import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { newNote } from '../test/support/changes.ts';
import {
  secret,
  place,
  elsewhere,
  readBeforeTheEnd,
  readInTurns,
  untilEverybodyKnowsTheEnd,
  askingPairs,
} from './support/hidden-rounds.ts';
import { Scene } from './support/scene.ts';
import { shapesOf } from './support/shapes.ts';

/** Two places far from each other, where people could be busy. */
const workplaces = [
  { x: 11, y: 12 },
  { x: 4_321, y: -765 },
] as const;

describe('with people busy at different places until the mode has ended', () => {
  const scenes: Scene[] = [];

  afterEach(async () => {
    for (const scene of scenes.splice(0)) await scene.close();
  });

  it.each(
    (['shown', 'anonymous'] as const).flatMap((names) =>
      askingPairs.map((pair) => ({ ...pair, names })),
    ),
  )(
    'WRK-04 AK5, AK12: with names $names should tell $who the same about them, also after the reveal',
    async ({ names, readers }) => {
      const round = { names, others: 'count', where: 'board' } as const;
      scenes.push(await Scene.create(readers), await Scene.create(readers));

      const [here, there] = await Promise.all(
        workplaces.map(async (at, index) => {
          const scene = scenes[index];
          if (scene === undefined) throw new Error('Every place needs a scene');
          const writer = await scene.startRound(round);
          await writer.newNote(place).write(secret);
          writer.act(at, scene.openNote);
          await scene.moveModerator(at);
          await scene.untilNotesAreCounted(1);
          await readInTurns(scene);
          await scene.reveal();
          const own = await scene.revealedNote();
          writer.act(at, index === 0 ? own : scene.openNote);
          await scene.moveModerator(at);
          await scene.untilIncognitoEnds();
          await readInTurns(scene);
          return shapesOf(scene.heard);
        }),
      );

      expect(there).toEqual(here);
    },
  );
});

describe('with somebody using the laser pointer until the mode has ended, or only the usual one', () => {
  const scenes: Scene[] = [];

  afterEach(async () => {
    for (const scene of scenes.splice(0)) await scene.close();
  });

  it.each(askingPairs)(
    'ZUS-12 AK4: should tell $who the same about both, also after the reveal',
    async ({ readers }) => {
      const round = { names: 'shown', others: 'count', where: 'board' } as const;
      scenes.push(await Scene.create(readers), await Scene.create(readers));

      const [drawing, resting] = await Promise.all(
        [{ laser: true as const }, {}].map(async (more, index) => {
          const scene = scenes[index];
          if (scene === undefined) throw new Error('Every person needs a scene');
          const writer = await scene.startRound(round);
          await writer.newNote(place).write(secret);
          writer.act(elsewhere, scene.openNote, more);
          await scene.untilNotesAreCounted(1);
          await readInTurns(scene);
          await scene.reveal();
          await scene.revealedNote();
          writer.act(elsewhere, scene.openNote, more);
          await scene.untilIncognitoEnds();
          await readInTurns(scene);
          return shapesOf(scene.heard);
        }),
      );

      expect(drawing).toEqual(resting);
      expect(scenes[0]?.heard.filter(({ text }) => text.includes('laser'))).toEqual([]);
    },
  );
});

describe('with an open note after a round without names, taken from a pad or not', () => {
  const scenes: Scene[] = [];

  afterEach(async () => {
    for (const scene of scenes.splice(0)) await scene.close();
  });

  it.each(askingPairs)(
    'NOT-09 AK4, WRK-04 AK15: should tell $who the same about both',
    async ({ readers }) => {
      const round = { names: 'withheld', others: 'count', where: 'board' } as const;
      scenes.push(await Scene.create(readers), await Scene.create(readers));

      const [free, taken] = await Promise.all(
        [false, true].map(async (isTaken, index) => {
          const scene = scenes[index];
          if (scene === undefined) throw new Error('Every note needs a scene');
          const writer = await scene.startRound(round);
          await writer.newNote(place).write(secret);
          await scene.untilNotesAreCounted(1);
          await scene.reveal();
          await scene.revealedNote();
          // The revealed note lies on top of everything, so the next layer is its own.
          scene.nextOrder();
          const props = { ...elsewhere, order: scene.nextOrder(), pad: isTaken ? scene.pad : null };
          await writer.change(newNote(randomUUID(), props));
          await readBeforeTheEnd(scene);
          await untilEverybodyKnowsTheEnd(scene);
          const before = shapesOf(scene.heard);
          const from = Date.now();
          await readInTurns(scene);
          return { before, after: shapesOf(scene.heardSince(from)) };
        }),
      );

      expect(taken?.before).toEqual(free?.before);
      expect(taken?.after).toEqual(free?.after);
    },
  );
});

describe('with somebody working on the own note without a name after the mode has ended, or only pointing', () => {
  const scenes: Scene[] = [];

  afterEach(async () => {
    for (const scene of scenes.splice(0)) await scene.close();
  });

  it.each(
    (['withheld', 'anonymous'] as const).flatMap((names) =>
      askingPairs.map((pair) => ({ ...pair, names })),
    ),
  )(
    'WRK-04 AK14: with names $names should tell $who the same about both, also after undo',
    async ({ names, readers }) => {
      const round = { names, others: 'count', where: 'board' } as const;
      scenes.push(await Scene.create(readers), await Scene.create(readers));

      const [working, pointing] = await Promise.all(
        [true, false].map(async (isWorking, index) => {
          const scene = scenes[index];
          if (scene === undefined) throw new Error('Every person needs a scene');
          const writer = await scene.startRound(round);
          await writer.newNote(place).write(secret);
          await scene.untilNotesAreCounted(1);
          await scene.reveal();
          await scene.untilIncognitoEnds();
          const own = await scene.revealedNote();
          const more = isWorking
            ? { moving: { objects: [own], dx: 5, dy: 5 } }
            : { selection: [], writing: null };
          writer.act(workplaces[0], own, more);
          await readInTurns(scene);
          await writer.change({ op: 'delete', object: own });
          await writer.change({ op: 'restore', object: own });
          await scene.updateSearch();
          writer.act(workplaces[1], own, more);
          await readInTurns(scene);
          return shapesOf(scene.heard);
        }),
      );

      expect(working).toEqual(pointing);
      // The pointer is back, so the test would notice the rest.
      expect(working?.filter((shape) => shape.includes('.pointer.x 4321'))).not.toEqual([]);
    },
  );
});
