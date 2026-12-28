import { expect, it } from 'vitest';
import { partsOf, type KnownModule } from '../apps/web/build/board-chunk.ts';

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

const isPage = (id: string): boolean => id === 'overview';

it('Q-08: with a page should put together what nobody else needs', () => {
  const { own } = partsOf(['board'], lookUp, isPage);

  expect([...own].toSorted()).toEqual(['board', 'canvas', 'shader']);
});

it('Q-08: with a module of another page should leave it out, or that page would load the board', () => {
  const { shared } = partsOf(['board'], lookUp, isPage);

  expect(shared.has('card')).toBe(false);
  expect(shared.has('switch')).toBe(true);
});

it('Q-08: with every part should only import itself and those after it', () => {
  const { own, shared, common } = partsOf(['board'], lookUp, isPage);
  const importsOf = (part: ReadonlySet<string>) =>
    [...part].flatMap((id) => lookUp(id)?.importedIds ?? []);

  expect(importsOf(shared).filter((id) => own.has(id))).toEqual([]);
  expect(importsOf(common).filter((id) => own.has(id) || shared.has(id))).toEqual([]);
  expect([...own, ...shared, ...common].toSorted()).toEqual([
    'board',
    'canvas',
    'card',
    'shader',
    'switch',
    'vue',
  ]);
});
