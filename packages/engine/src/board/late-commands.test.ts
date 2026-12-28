import { expect, it } from 'vitest';
import { testObject } from '../test-support.ts';
import { LaterPart } from './later-part.ts';
import * as laterWork from './later-work.ts';
import { setUpWith } from './test-support.ts';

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
