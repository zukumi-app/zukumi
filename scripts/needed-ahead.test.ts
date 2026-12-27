import { expect, it } from 'vitest';
import { neededAhead } from '../apps/web/build/needed-ahead.ts';

const needed = ['_nuxt/shared.js', '_nuxt/part.css'];

function askedFrom(hostId: string): string[] {
  const { plugin, resolveDependencies } = neededAhead();
  plugin.generateBundle(null, {
    '_nuxt/entry.js': { type: 'chunk', isEntry: true },
    '_nuxt/board.js': { type: 'chunk', isEntry: false },
  });
  return resolveDependencies('_nuxt/part.js', needed, { hostId });
}

it('Q-08: with a whole page should ask for all of its files at once', () => {
  expect(askedFrom('_nuxt/entry.js')).toEqual(needed);
});

it('Q-08: with a part of a page should only ask for its styles along with it', () => {
  expect(askedFrom('_nuxt/board.js')).toEqual(['_nuxt/part.css']);
});
