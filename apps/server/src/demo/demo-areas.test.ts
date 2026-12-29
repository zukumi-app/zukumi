import { pairsOf, plainText, type BoardObject, type ObjectKind } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { demoPersons } from '../identity/demo-persons.ts';
import { demoAreaBoards, type DemoArea } from './demo-areas.ts';
import { demoLanguages } from './demo-board.ts';

const accountOf = (key: string): string => {
  const person = demoPersons.find((candidate) => candidate.key === key);
  if (person === undefined) throw new Error(`Nobody is called "${key}"`);
  return person.id;
};

/** What the first demo board does not show, by the board that does. */
const shown: Readonly<Record<DemoArea, readonly ObjectKind[]>> = {
  planning: ['kanban', 'card', 'table', 'mindmap_node', 'stack', 'note', 'sticker', 'frame'],
  process: ['lanes', 'shape', 'connector', 'frame'],
  workshop: ['frame', 'shape', 'note', 'table'],
};

const textsOf = (objects: readonly BoardObject[]): string[] =>
  objects.flatMap(({ texts }) => Object.values(texts).map(({ content }) => plainText(content)));

describe.each(demoLanguages)('in the language %s', (language) => {
  const boards = new Map(demoAreaBoards(language, accountOf).map((board) => [board.area, board]));

  it.each(pairsOf(shown))(
    'BRD-07 AK1: with the board for the area "%s" should show its objects, filled with text',
    (area, kinds) => {
      const { name = '', objects = [] } = boards.get(area) ?? {};

      expect(name).not.toBe('');
      expect([...new Set(objects.map(({ kind }) => kind))]).toEqual(
        expect.arrayContaining([...kinds]),
      );
      expect(textsOf(objects).filter((text) => text !== '').length).toBeGreaterThan(10);
    },
  );

  it('BRD-07 AK1: with the board for a workshop should bring an agenda that leads to its frames', () => {
    const { steps = [], objects = [] } = boards.get('workshop') ?? {};

    const frames = new Set(objects.filter(({ kind }) => kind === 'frame').map(({ id }) => id));
    expect(steps.length).toBeGreaterThan(1);
    expect(steps.every(({ frame }) => frame !== null && frames.has(frame))).toBe(true);
  });

  it('BRD-07 AK2: with notes from a workshop should only name demo persons as authors', () => {
    const { objects = [] } = boards.get('workshop') ?? {};

    const authors = objects.flatMap(({ props }) => ('author' in props ? [props.author] : []));
    expect(new Set(authors)).toEqual(new Set(['mira', 'jonas', 'aylin'].map(accountOf)));
  });

  it('BRD-07 AK1: with the board to plan on should let people change everything', () => {
    const { objects = [] } = boards.get('planning') ?? {};

    expect(objects.filter(({ props }) => props.locked || props.protected)).toEqual([]);
  });
});

it('BRD-07 AK2: with every language should fill the same boards', () => {
  const contents = demoLanguages.map((language) =>
    demoAreaBoards(language, accountOf).map(({ area, objects }) => [
      area,
      objects.map(({ kind }) => kind),
    ]),
  );

  expect(new Set(contents.map((boards) => JSON.stringify(boards))).size).toBe(1);
});
