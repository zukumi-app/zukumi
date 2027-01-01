import { expect, it, vi } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import type { Figure } from './kind-view.ts';

const here: Figure = {
  ...{ label: 'Person A', initials: 'PA', picture: null },
  ...{ color: 'plum', isHere: true },
};
const portrait = { key: 'p1/one', load: vi.fn<() => Promise<ImageBitmap>>() };

function draw(figure: Figure | null, person = 'p1') {
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.setCaptionTools({ language: 'en', personName: () => null, figureOf: () => figure });
  scene.load(new TestDocument(testObject('a', 'person_figure', { person })));
  const show = () => {
    const entry = scene.get('a');
    if (entry === undefined) throw new Error('There is no person.');
    scene.layOut(entry);
    const { items } = scene.groupOf(entry);
    const fills = items.flatMap((item) => (item.type === 'path' ? (item.fill ?? []) : []));
    const words = items.flatMap((item) => (item.type === 'text' ? item.text.paragraphs : []));
    return { items, fills, words };
  };
  return { scene, show };
}

it('WRK-09 AK4: with a person here should draw a circle with their initials in a ring of their colour', () => {
  const { fills, words } = draw(here).show();

  expect(fills).toContain('person-plum');
  expect(words).toEqual(['PA', 'Person A']);
});

it('WRK-09 AK3: with a person away should only leave out the ring', () => {
  const { fills, words } = draw({ ...here, isHere: false }).show();

  expect(fills).not.toContain('person-plum');
  expect(fills).toContain('note-sand');
  expect(words).toEqual(['PA', 'Person A']);
});

it('WRK-09 AK3: with the person back should draw the ring again', () => {
  const { scene, show } = draw({ ...here, isHere: false });
  show();

  scene.setCaptionTools({ language: 'en', personName: () => null, figureOf: () => here });

  expect(show().fills).toContain('person-plum');
});

it('WRK-09 AK4: with a picture should lay it over the initials, also while the person is away', () => {
  for (const isHere of [true, false]) {
    const { items } = draw({ ...here, isHere, picture: portrait }).show();
    const types = items.map(({ type }) => type);

    expect(types.indexOf('portrait')).toBeGreaterThan(types.indexOf('text'));
    expect(items.find(({ type }) => type === 'portrait')).toMatchObject({ x: 6, y: 6, size: 60 });
  }
});

it('WRK-09: with the account gone should only say so, without a ring', () => {
  const gone = { label: 'Former member', initials: '', color: null } as const;

  const { fills, words } = draw({ ...here, ...gone }).show();

  expect(fills.filter((fill) => fill.startsWith('person-'))).toEqual([]);
  expect(words).toEqual(['Former member']);
});

it('WRK-04 AK13: with nobody to be recognised should draw everybody alike, without a word or a ring', () => {
  const people = ['p1', 'p2', 'p3', 'p4'];

  const unknown = people.map((person) => draw(null, person).show());

  expect(new Set(unknown.map(({ items }) => JSON.stringify(items))).size).toBe(1);
  expect(unknown[0]?.words).toEqual([]);
  expect(unknown[0]?.fills.filter((fill) => fill.startsWith('person-'))).toEqual([]);
});

it('WRK-04 AK13: with people to be named again should draw them as before', () => {
  const { scene, show } = draw({ ...here, picture: portrait });
  const before = show().items;
  const tools = { language: 'en', personName: () => null } as const;

  scene.setCaptionTools({ ...tools, figureOf: () => null });
  const hidden = show().items;
  scene.setCaptionTools({ ...tools, figureOf: () => ({ ...here, picture: portrait }) });

  expect(hidden.map(({ type }) => type)).not.toContain('portrait');
  expect(show().items).toEqual(before);
});
