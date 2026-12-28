import { expect, it } from 'vitest';
import { testObject } from '../test-support.ts';
import { setUp } from './test-support.ts';
import { readsOf } from './test-support/reads.ts';

const notes = Array.from({ length: 50 }, (...[, index]) =>
  testObject(`n${String(index)}`, 'note', { x: 5000 + 300 * index }),
);

it('with the mouse moved over free ground should look at each object once', () => {
  const { scene, send } = setUp(...notes);
  const looks = readsOf(scene.layers, 'extent');

  send('pointermove', 100, 100);

  expect(looks).toHaveLength(scene.layers.length);
});

it('with an object put below a resting pointer should find it with the next movement', () => {
  const { interaction, document, scene, send } = setUp();
  send('pointermove', 100, 100);
  document.put(testObject('late', 'note', { x: -450, y: -250 }));
  scene.refresh(['late']);

  send('pointermove', 100, 100);

  expect(interaction.hovered).toBe('late');
});
