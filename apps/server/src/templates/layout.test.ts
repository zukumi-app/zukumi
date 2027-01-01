import { randomUUID } from 'node:crypto';
import { plainText, type Id } from '@zukumi/model';
import { expect, it } from 'vitest';
import { Layout } from './layout.ts';

const frame = randomUUID();
const place = { x: 0, y: 0, width: 400, height: 300 };
const note = { color: 'mint', format: 'normal', scale: 1 } as const;
const cells = { widths: [200, 200], heights: [60] };
const texts = Object.fromEntries(['title', 'text'].map((key) => [key, key]));

/** Everything a template consists of, by what it is for. */
const parts: Readonly<Record<string, (layout: Layout) => Id>> = {
  'a frame': (layout) => layout.frame('title', place),
  'an instruction': (layout) => layout.words('text', place, { fontSize: 26 }, frame),
  'an area with a heading': (layout) => layout.area('title', place, 'mint', frame),
  'a line': (layout) => layout.line(place, { x: 10, y: 10 }, frame),
  'a drawing': (layout) => layout.scenery(place, { fill: 'mint' }, frame),
  'lanes with their headings': (layout) => layout.lanes(place, 100, ['title'], frame),
  'a shape to work with': (layout) => layout.shape('text', place, {}, frame),
  'a note': (layout) => layout.note('text', place, note, frame),
  'a pad': (layout) => layout.pad(place, 'mint', frame),
  'a table': (layout) => layout.table(place, cells, [['title', null]], frame),
  'a kanban board': (layout) => layout.kanban(place, 200, [{ title: 'title', cards: [] }], frame),
};

it.each(Object.entries(parts))(
  'BRD-06 AK5: with %s should leave everybody free to change and delete it',
  (_name, add) => {
    const layout = new Layout(texts);

    add(layout);

    const held = layout.objects.filter(({ props }) => props.locked || props.protected);
    expect(layout.objects).not.toEqual([]);
    expect(held).toEqual([]);
  },
);

it('BRD-06 AK1: with a text for several places should put the number of each into it', () => {
  const layout = new Layout({ group: 'Group {number}' });

  for (const text of ['group#1', 'group#2']) layout.shape(text, place, {}, frame);

  const shown = layout.objects.map((object) =>
    Object.values(object.texts).map((each) => each.content),
  );
  expect(shown.flat().map(plainText)).toEqual(['Group 1', 'Group 2']);
});

it('BRD-06 AK1: with an unknown text should fail', () => {
  expect(() => new Layout({}).frame('title', place)).toThrow('no text called "title"');
});
