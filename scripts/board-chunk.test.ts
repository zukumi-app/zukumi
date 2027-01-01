import { expect, it } from 'vitest';
import { neededBy, partsOf, type KnownModule } from '../apps/web/build/board-chunk.ts';

/** Modules with what they import, the later ones after an arrow. */
const graph: Readonly<Record<string, { now: string[]; later: string[] }>> = {
  entry: { now: ['vue'], later: ['overview', 'board', 'settings'] },
  overview: { now: ['vue', 'card'], later: [] },
  settings: { now: ['switch'], later: [] },
  board: { now: ['vue', 'card', 'switch', 'canvas'], later: ['search'] },
  canvas: { now: ['shader'], later: [] },
  search: { now: ['shader', 'field'], later: [] },
  vue: { now: [], later: [] },
  card: { now: [], later: [] },
  switch: { now: [], later: [] },
  shader: { now: [], later: [] },
  field: { now: [], later: [] },
};

function lookUp(id: string): KnownModule | null {
  const module = graph[id];
  if (module === undefined) return null;
  const having = (kind: 'now' | 'later') =>
    Object.keys(graph).filter((other) => graph[other]?.[kind].includes(id) === true);
  return {
    importedIds: module.now,
    dynamicallyImportedIds: module.later,
    importers: having('now'),
    dynamicImporters: having('later'),
  };
}

it('Q-08: with a page should put together what nobody else needs', () => {
  const { own } = partsOf(['board'], lookUp);

  expect([...own].toSorted()).toEqual(['board', 'canvas', 'shader']);
});

it('Q-08: with a module of another page should put it where every page begins, or that page would load the board', () => {
  const { own, first } = partsOf(['board'], lookUp);

  expect([...first].toSorted()).toEqual(['card', 'entry', 'switch', 'vue']);
  expect([...first].filter((id) => own.has(id))).toEqual([]);
});

it('Q-08: with the engine in a file of its own should hold all it imports', () => {
  const ofEngine = neededBy('canvas', lookUp);

  expect([...ofEngine].toSorted()).toEqual(['canvas', 'shader']);
});

it('Q-08: with what every page begins with should not wait for the page', () => {
  const { own, first } = partsOf(['board'], lookUp);

  const imported = [...first].flatMap((id) => lookUp(id)?.importedIds ?? []);

  expect(imported.filter((id) => own.has(id))).toEqual([]);
});
