import { expect, it, vi } from 'vitest';
import { testObject } from '../test-support.ts';
import { LaterPart } from './later-part.ts';
import * as laterWork from './later-work.ts';
import { setUpWith } from './test-support.ts';
import { neighbour, rightPoint } from './test-support/interaction.ts';

it('NOT-03: with something else selected before the code is there should scale what was dragged', async () => {
  const { promise, resolve } = Promise.withResolvers<typeof laterWork>();
  const beside = testObject('b', 'note', { x: 210 });
  const { interaction, intents, send } = setUpWith(new LaterPart(() => promise), [beside]);
  interaction.select(['a', 'b']);
  send('pointerdown', 910, 500);
  send('pointermove', 930, 520);
  send('pointermove', 951, 520);
  send('pointerup', 951, 520);
  interaction.select([]);
  const changed = (): string[] =>
    intents.flatMap((intent) =>
      intent.type === 'commit' ? intent.operations.map(({ object }) => object) : [],
    );
  expect(changed()).toEqual([]);

  resolve(laterWork);
  await promise;
  await Promise.resolve();
  await Promise.resolve();

  expect(changed()).toEqual(['a', 'b']);
});

it('OBJ-14 AK4: with a connector drawn before the code is there should save it afterwards', async () => {
  const { promise, resolve } = Promise.withResolvers<typeof laterWork>();
  const { intents, send } = setUpWith(new LaterPart(() => promise), [neighbour]);
  send('pointermove', ...rightPoint);
  send('pointerdown', ...rightPoint);
  send('pointermove', 850, 420);
  send('pointerup', 900, 420);
  const before = [...intents];

  resolve(laterWork);

  await vi.waitFor(() => {
    expect(intents).toMatchObject([
      {
        type: 'commit',
        operations: [{ props: { start: { object: 'a' }, end: { object: 'b' } } }],
      },
    ]);
  });
  expect(before).toEqual([]);
});

it('BAR-01: with a connector finished by key before the code is there should save it afterwards', async () => {
  const { promise, resolve } = Promise.withResolvers<typeof laterWork>();
  const { interaction, selection, intents } = setUpWith(new LaterPart(() => promise), [neighbour]);
  interaction.startConnecting('a');
  selection.follow('b');
  interaction.run({ type: 'open_focused' });

  resolve(laterWork);

  await vi.waitFor(() => {
    expect(intents).toMatchObject([
      {
        type: 'commit',
        operations: [{ props: { start: { object: 'a' }, end: { object: 'b' } } }],
      },
    ]);
  });
  expect(interaction.gesture).toBe('none');
});

it('ZUS-05 AK2: with the right to edit gone before the code is there should save no connector', async () => {
  const { promise, resolve } = Promise.withResolvers<typeof laterWork>();
  const late = new LaterPart(() => promise);
  const { intents, scene, send, settings } = setUpWith(late, [neighbour]);
  send('pointermove', ...rightPoint);
  send('pointerdown', ...rightPoint);
  send('pointermove', 850, 420);
  send('pointerup', 900, 420);
  settings.readOnly = true;
  const caughtUp = new Promise<void>((done) => {
    late.use(() => {
      done();
    });
  });

  resolve(laterWork);
  await caughtUp;

  expect(intents).toEqual([]);
  expect(scene.get('new-1')).toBeUndefined();
});

it('ZFL-07 AK1: with a note moved before the code is there should lay it where the pointer lets go', () => {
  const { intents, send } = setUpWith(new LaterPart(() => Promise.withResolvers<never>().promise), [
    testObject('b', 'note', { x: 0, y: 300 }),
  ]);

  send('pointerdown', 600, 400);
  send('pointermove', 650, 400);
  send('pointerup', 603, 400);

  expect(intents).toMatchObject([{ type: 'commit', operations: [{ props: { x: 3 } }] }]);
});
