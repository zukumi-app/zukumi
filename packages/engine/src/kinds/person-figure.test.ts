import { expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import type { Figure } from './kind-view.ts';

const here: Figure = { label: 'Person A', remark: '', color: 'plum', isHere: true };

function draw(figure: Figure | null, person = 'p1') {
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.setCaptionTools({ language: 'en', personName: () => null, figureOf: () => figure });
  scene.load(new TestDocument(testObject('a', 'person_figure', { person })));
  const show = () => {
    const entry = scene.get('a');
    if (entry === undefined) throw new Error('There is no figure.');
    scene.layOut(entry);
    const { items } = scene.groupOf(entry);
    const paths = items.flatMap((item) => (item.type === 'path' ? item : []));
    const names = items.flatMap((item) => (item.type === 'text' ? item : []));
    return { paths, names };
  };
  return { scene, show };
}

it('WRK-09 AK4: with a person here should draw the figure in their colour, with the name', () => {
  const { paths, names } = draw(here).show();

  expect(paths[1]).toMatchObject({ fill: 'person-plum', opacity: 1 });
  expect(names).toMatchObject([{ text: { paragraphs: ['Person A'] }, color: 'ink' }]);
});

it('WRK-09 AK3: with a person away should make only the figure pale and say so below the name', () => {
  const { paths, names } = draw({ ...here, remark: 'away', isHere: false }).show();

  expect(Math.max(...paths.map(({ opacity = 1 }) => opacity))).toBe(0.45);
  expect(names).toMatchObject([
    { text: { paragraphs: ['Person A'] }, color: 'ink-soft' },
    { text: { paragraphs: ['away'] }, color: 'ink-soft' },
  ]);
  expect(Number(names[1]?.y)).toBeGreaterThan(Number(names[0]?.y));
});

it('WRK-09 AK3: with the person back should draw the figure strongly again', () => {
  const { scene, show } = draw({ ...here, isHere: false });
  show();

  scene.setCaptionTools({ language: 'en', personName: () => null, figureOf: () => here });

  expect(show().paths[1]).toMatchObject({ opacity: 1 });
});

it('WRK-09: with the account gone should only say so, in no colour of a person', () => {
  const { paths, names } = draw({
    ...here,
    label: 'Former member',
    color: null,
    isHere: false,
  }).show();

  expect(paths[1]).toMatchObject({ fill: 'ink-soft', opacity: 0.45 });
  expect(names).toMatchObject([{ text: { paragraphs: ['Former member'] } }]);
});

it('WRK-09 AK3: with nobody known should draw a pale figure without a name', () => {
  const { paths, names } = draw(null).show();

  expect(paths[1]).toMatchObject({ fill: 'ink-soft', opacity: 0.45 });
  expect(names).toEqual([]);
});

it('WRK-04 AK13: with nobody to be recognised should draw everybody alike', () => {
  const people = ['p1', 'p2', 'p3', 'p4'];

  const known = people.map((person) => JSON.stringify(draw(here, person).show().paths));
  const unknown = people.map((person) => JSON.stringify(draw(null, person).show().paths));

  expect(new Set(known).size).toBeGreaterThan(1);
  expect(new Set(unknown).size).toBe(1);
  expect(known).not.toContain(unknown[0]);
});

it('WRK-04 AK13: with people to be named again should draw them as before', () => {
  const { scene, show } = draw(here);
  const before = show().paths;
  const tools = { language: 'en', personName: () => null } as const;

  scene.setCaptionTools({ ...tools, figureOf: () => null });
  const hidden = show().paths;
  scene.setCaptionTools({ ...tools, figureOf: () => here });

  expect(hidden).not.toEqual(before);
  expect(show().paths).toEqual(before);
});
