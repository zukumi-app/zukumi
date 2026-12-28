import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { withoutProtection } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { Layout } from './layout.ts';

const frame = randomUUID();
const place = { x: 0, y: 0, width: 400, height: 300 };
const texts = Object.fromEntries(['title', 'text'].map((key) => [key, key]));

/** Everything a template consists of, by what it is for. */
const parts: Readonly<Record<string, readonly [isFixed: boolean, add: (layout: Layout) => Id]>> = {
  'a frame': [true, (layout) => layout.frame('title', place)],
  'an instruction': [true, (layout) => layout.instruction('text', place, frame)],
  'an area with a heading': [true, (layout) => layout.panel('title', place, 'mint', frame)],
  'lanes with their headings': [true, (layout) => layout.lanes(place, 100, ['title'], frame)],
  'a shape to work with': [false, (layout) => layout.shape('text', place, {}, frame)],
  'a note': [false, (layout) => layout.note('text', place, 'mint', frame)],
  'a table': [false, (layout) => layout.table(place, place, [['title', null]], frame)],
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
