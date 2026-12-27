import { afterAll, beforeAll, expect, it } from 'vitest';
import { channels, routesToThings } from './channels.ts';
import { Scene } from './support/scene.ts';

let scene: Scene;

// During a round most of them are refused, so without one they have to show that they work at all.
beforeAll(async () => {
  scene = await Scene.create(['mira']);
  for (const route of routesToThings) {
    const exercise = Object.entries(channels.routes).find(([name]) => name === route)?.[1];
    if (typeof exercise !== 'function') continue;
    for (const observer of scene.observers) await exercise(observer, scene);
  }
}, 60_000);

afterAll(async () => {
  await scene.close();
});

it.each(routesToThings)('WRK-04 AK2: with no round on should let the owner use %s', (route) => {
  const answers = scene.heard.filter(({ channel }) => channel === `mira: ${route}`);

  expect(answers.map(({ text }) => text.slice(0, 3))).toEqual([expect.stringMatching(/^20\d$/)]);
});
