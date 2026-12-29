import { randomUUID } from 'node:crypto';
import { plainText, type Id } from '@zukumi/model';
import { withoutProtection } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { Layout } from './layout.ts';

const frame = randomUUID();
const place = { x: 0, y: 0, width: 400, height: 300 };
const note = { color: 'mint', format: 'normal', scale: 1 } as const;
const cells = { widths: [200, 200], heights: [60] };
const texts = Object.fromEntries(['title', 'text'].map((key) => [key, key]));

/** Everything a template consists of, by what it is for. */
const parts: Readonly<Record<string, readonly [isFixed: boolean, add: (layout: Layout) => Id]>> = {
  'a frame': [true, (layout) => layout.frame('title', place)],
  'an instruction': [true, (layout) => layout.words('text', place, { fontSize: 26 }, frame)],
  'an area with a heading': [true, (layout) => layout.area('title', place, 'mint', frame)],
  'a line': [true, (layout) => layout.line(place, { x: 10, y: 10 }, frame)],
  'a drawing': [true, (layout) => layout.scenery(place, { fill: 'mint' }, frame)],
  'lanes with their headings': [true, (layout) => layout.lanes(place, 100, ['title'], frame)],
  'a shape to work with': [false, (layout) => layout.shape('text', place, {}, frame)],
  'a note': [false, (layout) => layout.note('text', place, note, frame)],
  'a pad': [false, (layout) => layout.pad(place, 'mint', frame)],
  'a table': [false, (layout) => layout.table(place, cells, [['title', null]], frame)],
  'a kanban board': [
    false,
    (layout) => layout.kanban(place, 200, [{ title: 'title', cards: [] }], frame),
  ],
};

function propsOf(add: (layout: Layout) => Id) {
  const layout = new Layout(texts);
  const id = add(layout);
  const added = layout.objects.filter((object) => object.id === id);
  const [forFull] = added;
  // What people get who may edit but not protect.
  const [forEdit] = withoutProtection(added);
  return [forFull, forEdit].map((object) => ({
    locked: object?.props.locked,
    protected: object?.props.protected,
  }));
}

it.each(Object.entries(parts))(
  'BRD-06 AK5: with %s should protect only what holds the meeting together',
  (_name, [isFixed, add]) => {
    const [forFull, forEdit] = propsOf(add);

    expect(forFull).toEqual({ locked: isFixed, protected: isFixed });
    expect(forEdit).toEqual({ locked: isFixed, protected: false });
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
