import type { BoardObject } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import type { DrawItem } from './draw-item.ts';
import type { Figure } from './kind-view.ts';

const names: Readonly<Record<string, string>> = {
  p1: 'Person A',
  p2: 'Person B',
  p3: 'Person Ahornblatt-Winterling',
  p4: 'Aylin Torun',
};
/** Of those whose name has a short form. */
const shortNames: Readonly<Record<string, string>> = { p4: 'Aylin' };
const long = Array.from({ length: 60 }, () => 'Reparaturcafé').join(' ');

function draw(
  note: BoardObject,
  showsAuthor = true,
  figure: Figure | null = null,
): readonly DrawItem[] {
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.setCaptionTools({
    language: 'de',
    personName: (account) => shortNames[account] ?? names[account] ?? null,
    figureOf: () => figure,
    noteAuthor: (_note, account) => (showsAuthor ? (names[account] ?? null) : null),
  });
  scene.load(new TestDocument(note));
  const [entry] = scene.layers;
  if (entry === undefined) throw new Error('There is no note.');
  scene.layOut(entry);
  return scene.groupOf(entry).items;
}

/** The words in the footer from left to right, with where they begin and end. */
function footerOf(items: readonly DrawItem[]) {
  const words = items.flatMap((item) => {
    if (item.type !== 'text' || item.isExtra !== true) return [];
    const [line] = item.text.layout.lines;
    const text = item.text.paragraphs.join('').slice(line?.start, line?.end);
    return [{ text, left: item.x, right: item.x + (line?.width ?? 0) * item.scale }];
  });
  return words.toSorted((a, b) => a.left - b.left);
}

const signsIn = (items: readonly DrawItem[]) => items.filter(({ type }) => type === 'path');
const note = (props: object, text = 'Kasse'): BoardObject => testObject('n', 'note', props, text);

describe('the person in charge at the foot of a note', () => {
  it('WRK-09 AK1, NOT-08 AK4: with somebody in charge should name them on the right, with a figure', () => {
    const items = draw(note({ assignee: 'p2' }));

    expect(footerOf(items)).toMatchObject([{ text: 'Person B', right: 184 }]);
    // Coat with its edge and fold, face with two eyes. Nobody has said which hat.
    expect(signsIn(items)).toHaveLength(6);
  });

  it('WRK-09 AK1: with an author as well should name both without letting them touch', () => {
    const words = footerOf(draw(note({ author: 'p3', assignee: 'p2' })));

    // The longer name goes on behind three dots.
    expect(words.map(({ text }) => text)).toEqual(['Person', '…', 'Person B']);
    expect(words[0]?.left).toBe(16);
    // The sign for a person stands in between.
    expect(words[2]?.left).toBeGreaterThan((words[1]?.right ?? Infinity) + 9);
  });

  it('NOT-08 AK4: with somebody in charge should shorten the name of the author as well', () => {
    const words = footerOf(draw(note({ author: 'p4', assignee: 'p2' })));

    expect(words.map(({ text }) => text)).toEqual(['Aylin', 'Person B']);
  });

  it('NOT-08 AK4: with nobody in charge should name the author in full', () => {
    const words = footerOf(draw(note({ author: 'p4' })));

    expect(words.map(({ text }) => text)).toEqual(['Aylin Torun']);
  });

  it('NOT-07 AK1, NOT-08 AK4: with authors hidden should not name them beside somebody in charge either', () => {
    const words = footerOf(draw(note({ author: 'p4', assignee: 'p2' }), false));

    expect(words.map(({ text }) => text)).toEqual(['Person B']);
  });

  it('with nobody in charge should leave the footer as it was', () => {
    const items = draw(note({ author: 'p1' }));

    expect(footerOf(items)).toMatchObject([{ text: 'Person A', left: 76 }]);
    expect(signsIn(items)).toEqual([]);
  });

  it('with somebody in charge nobody knows should show nothing in their place', () => {
    expect(footerOf(draw(note({ assignee: 'p9' })))).toEqual([]);
  });

  it('NOT-04 AK6: with more text than fits should show the sign for it instead of the author', () => {
    const items = draw(note({ author: 'p1', assignee: 'p2' }, long));

    expect(footerOf(items)).toMatchObject([{ text: 'Person B' }]);
    // Three dots and the figure.
    expect(signsIn(items)).toHaveLength(9);
  });

  it('NOT-08 AK4: with the person known should draw their figure in their colour', () => {
    const figure = { label: 'Person B', remark: '', color: 'ocean', isHere: false } as const;

    const items = draw(note({ assignee: 'p2' }), true, figure);

    const fills = signsIn(items).map((item) => (item.type === 'path' ? item.fill : null));
    expect(fills).toContain('person-ocean');
  });
});
