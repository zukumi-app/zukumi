import { kinds, type BoardObject, type DocumentView } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { creationAt, creationOf, around } from './object-creation';

const object = '00000000-0000-4000-8000-000000000001';
const template = { kind: 'sticker', props: kinds.sticker.defaults() } as const;

function viewOf(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((entry) => [entry.id, entry]));
  return { size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() };
}

it('with a corner given should lie there, above everything else', () => {
  const below = boardObject('note', { order: 'V00005' });

  const { kind, props } = creationAt(template, object, { x: 10.4, y: 20 }, { view: viewOf(below) });

  expect(kind).toBe('sticker');
  expect(props).toMatchObject({ x: 10, y: 20, emoji: 'thumbs_up', parent: null });
  expect(props.order > 'V00005').toBe(true);
});

it('OBJ-05 AK1: with a corner within a frame should belong to it', () => {
  const frame = boardObject('frame');

  const { props } = creationAt(template, object, { x: 50, y: 50 }, { view: viewOf(frame) });

  expect(props.parent).toBe(frame.id);
});

it('ZFL-10 AK5: with a place wanted should ask for as much as the object needs', () => {
  const { props } = creationOf(
    template,
    object,
    ({ width, height }) => ({ x: width, y: -height }),
    { view: viewOf() },
  );

  expect(props).toMatchObject({ x: 96, y: -96 });
});

it('ZFL-16 AK2: with a point given should lie around it', () => {
  const { props } = creationOf(template, object, around({ x: 100, y: 100 }), { view: viewOf() });

  expect(props).toMatchObject({ x: 52, y: 52 });
});
