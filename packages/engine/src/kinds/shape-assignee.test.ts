import type { BoardObject, ShapeProps } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import type { DrawItem } from './draw-item.ts';

const figure = { label: 'Mira', remark: '', color: 'ocean', isHere: true } as const;
const upright = ['rectangle', 'rounded_rectangle', 'process'] as const;
const others = ['ellipse', 'diamond', 'triangle', 'star', 'cylinder', 'speech_bubble'] as const;

const shape = (props: Partial<ShapeProps> = {}, text = ''): BoardObject =>
  testObject('s', 'shape', { width: 180, height: 120, assignee: 'mira', ...props }, text);

function show(object: BoardObject, name: string | null = 'Mira') {
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.setCaptionTools({ language: 'de', personName: () => name, figureOf: () => figure });
  scene.load(new TestDocument(object));
  const [entry] = scene.layers;
  if (entry === undefined) throw new Error('There is no shape.');
  scene.layOut(entry);
  const { items } = scene.groupOf(entry);
  return { scene, entry, items, ...nameIn(items) };
}

/** The first line of the name, with where it stands. */
function nameIn(items: readonly DrawItem[]) {
  const [words] = items.flatMap((item) =>
    item.type === 'text' && item.isExtra === true ? [item] : [],
  );
  const [line] = words?.text.layout.lines ?? [];
  if (words === undefined || line === undefined) return { name: null, left: 0, right: 0, top: 0 };
  return {
    name: words.text.paragraphs.join('').slice(line.start, line.end),
    color: words.color,
    left: words.x,
    right: words.x + line.width,
    top: words.y,
  };
}

const fillsOf = (items: readonly DrawItem[]) =>
  items.map((item) => (item.type === 'path' ? item.fill : null));

describe('the person in charge of a shape', () => {
  it.each(upright)('OBJ-14 AK12: with a %s should name them at its lower right', (variant) => {
    const { name, left, right, top } = show(shape({ variant }));

    expect(name).toBe('Mira');
    expect(left).toBeGreaterThan(90);
    expect(right).toBeLessThan(180);
    expect(top).toBeGreaterThan(90);
    expect(top).toBeLessThan(120);
  });

  it('OBJ-14 AK12: with a name should draw the figure in the colour of the person', () => {
    const { items } = show(shape());

    expect(fillsOf(items)).toContain('person-ocean');
  });

  it.each(others)('OBJ-14 AK12: with a %s should name them right below', (variant) => {
    const { name, left, top } = show(shape({ variant }));

    expect(name).toBe('Mira');
    expect(top).toBeGreaterThan(120);
    expect(top).toBeLessThan(130);
    // Connectors arrive in the middle.
    expect(left).toBeGreaterThan(100);
  });

  it.each([
    ['a narrow shape', { width: 80 }, 120],
    ['a low shape', { height: 40 }, 40],
  ])('OBJ-14 AK12: with %s should name them below', (_, props, lowerEdge) => {
    const { name, top } = show(shape(props));

    expect(name).toBe('Mira');
    expect(top).toBeGreaterThan(lowerEdge);
  });

  it('OBJ-14 AK12: with a text at the lower edge should name them below instead of moving it', () => {
    const text = { verticalAlign: 'bottom' } as const;
    const before = show(shape({ ...text, assignee: null }, 'Kasse')).items;

    const { items, top } = show(shape(text, 'Kasse'));

    expect(top).toBeGreaterThan(120);
    expect(items.slice(0, before.length)).toEqual(before);
  });

  it('OBJ-14 AK11, AK12: with a text that makes the shape grow should name them below all of it', () => {
    const { entry, top } = show(shape({}, Array.from({ length: 60 }, () => 'Kasse').join(' ')));

    expect(entry.box.height).toBeGreaterThan(120);
    expect(top).toBeGreaterThan(entry.box.height);
  });

  it('OBJ-14 AK12: with a text that leaves room should name them within the shape', () => {
    const { top } = show(shape({}, 'Kasse'));

    expect(top).toBeLessThan(120);
  });

  it.each([
    ['paper', { fill: 'mint' }, 'note-ink'],
    ['no fill', { fill: 'none' }, 'ink'],
    ['the board below', { fill: 'mint', variant: 'ellipse' }, 'ink'],
  ] as const)('OBJ-14 AK12: with the name on %s should be readable there', (_, props, color) => {
    expect(show(shape(props)).color).toBe(color);
  });

  it('OBJ-14 AK12: with a long name should cut it instead of covering the shape', () => {
    const { name, left, items } = show(shape(), 'Maximiliane-Alexandrine von Winterling');

    const words = items.filter((item) => item.type === 'text' && item.isExtra);
    expect(name).not.toBe('Maximiliane-Alexandrine von Winterling');
    expect(words).toHaveLength(2);
    expect(left).toBeGreaterThan(60);
  });

  it.each([
    ['nobody in charge', shape({ assignee: null }), 'Mira'],
    ['no names shown to anybody', shape(), null],
  ])('WRK-04 AK13: with %s should show neither name nor figure', (_, object, shownName) => {
    const { items, name } = show(object, shownName);

    expect(name).toBeNull();
    expect(fillsOf(items)).not.toContain('person-ocean');
  });

  it('OBJ-14 AK12: with the name below should keep the size and count it as part of the drawing', () => {
    const { entry } = show(shape({ variant: 'ellipse' }));

    expect(entry.rect).toMatchObject({ width: 180, height: 120 });
    expect(entry.extent.height).toBeGreaterThan(130);
  });
});
