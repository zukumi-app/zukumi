import { kinds, outerRect, type BoardObject, type DocumentView, without } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import type { Frame } from '../frames/frame-order';
import { creationIn, moveInto, type BoardPlaces } from './into-frame';

const frameOf = (props: Partial<Frame['props']> = {}): Frame =>
  boardObject('frame', { x: 1000, y: 0, width: 600, height: 400, ...props }, { id: 'frame' });
const noteAt = (id: string, x: number, y: number, parent: string | null = null): BoardObject =>
  boardObject('note', { x, y, parent }, { id });

function placesOn(view: DocumentView, unseen?: BoardObject): BoardPlaces {
  return {
    view,
    isUnseen: (id) => id === unseen?.id,
    isFixed: ({ props }) => props.locked,
    boundsOf: (id) => {
      const object = view.get(id);
      return object === undefined ? null : outerRect(object, (other) => view.get(other));
    },
  };
}

function areaOf(object: BoardObject) {
  return outerRect(object, () => undefined);
}

it('BAR-02 AK1: with a note moved into a frame should lie in it beside what is there', () => {
  const [frame, there, moved] = [
    frameOf(),
    noteAt('there', 1020, 20, 'frame'),
    noteAt('moved', 0, 0),
  ];

  const operations = moveInto(frame, [moved], areaOf(moved), placesOn(viewOf(frame, there, moved)));

  expect(operations).toEqual([
    { op: 'set', object: 'moved', props: { x: 1240, y: 20, parent: 'frame' } },
  ]);
});

it('BAR-02 AK1: with a frame without room should grow it and still hold the note', () => {
  const frame = frameOf({ width: 240, height: 240 });
  const [there, moved] = [noteAt('there', 1020, 20, 'frame'), noteAt('moved', 0, 0)];

  const operations = moveInto(frame, [moved], areaOf(moved), placesOn(viewOf(frame, there, moved)));

  expect(operations).toEqual([
    { op: 'set', object: 'frame', props: { width: 240, height: 460 } },
    { op: 'set', object: 'moved', props: { x: 1020, y: 240, parent: 'frame' } },
  ]);
});

it('BAR-02 AK1: with a locked frame without room should leave the frame as it is', () => {
  const frame = frameOf({ width: 240, height: 240, locked: true });
  const [there, moved] = [noteAt('there', 1020, 20, 'frame'), noteAt('moved', 0, 0)];

  const operations = moveInto(frame, [moved], areaOf(moved), placesOn(viewOf(frame, there, moved)));

  expect(operations).toEqual([{ op: 'set', object: 'moved', props: { x: 1020, y: 240 } }]);
});

it('BAR-02 AK1: with a new note in a frame should be held by it', () => {
  const props = without(kinds.note.defaults(), 'author');
  const frame = frameOf();

  const operations = creationIn(frame, { kind: 'note', props }, 'new', placesOn(viewOf(frame)));

  expect(operations).toEqual([
    expect.objectContaining({
      op: 'create',
      object: 'new',
      props: expect.objectContaining({ x: 1020, y: 20, parent: 'frame' }) as unknown,
    }),
  ]);
});

it('BAR-02 AK1: with a new note in a frame smaller than it should grow the frame around it', () => {
  const props = without(kinds.note.defaults(), 'author');
  const frame = frameOf({ width: 220, height: 140 });

  const operations = creationIn(frame, { kind: 'note', props }, 'new', placesOn(viewOf(frame)));

  expect(operations).toEqual([
    { op: 'set', object: 'frame', props: { width: 240, height: 240 } },
    expect.objectContaining({
      op: 'create',
      object: 'new',
      props: expect.objectContaining({ x: 1020, y: 20, parent: 'frame' }) as unknown,
    }),
  ]);
});

it('WRK-04 AK2: with an own hidden note in the frame should move and create as if it were not there', () => {
  const frame = frameOf({ width: 240, height: 240 });
  const [secret, moved] = [noteAt('secret', 1020, 20, 'frame'), noteAt('moved', 0, 0)];
  const template = { kind: 'shape', props: { ...kinds.shape.defaults(), width: 100 } } as const;
  const changesOn = (places: BoardPlaces) => [
    ...moveInto(frame, [moved], areaOf(moved), places),
    ...creationIn(frame, template, 'new', places),
  ];

  const withoutHidden = changesOn(placesOn(viewOf(frame, moved)));
  const hidden = changesOn(placesOn(viewOf(frame, secret, moved), secret));
  const counted = changesOn(placesOn(viewOf(frame, secret, moved)));

  expect(hidden).toEqual(withoutHidden);
  expect(counted).not.toEqual(without);
});

it('BAR-02 AK1: with a text, which is as high as its words, moved into a frame should be held by it', () => {
  const [frame, text] = [
    frameOf(),
    boardObject('text', { x: 0, y: 0, width: 200 }, { id: 'text' }),
  ];
  const area = { x: 0, y: 0, width: 200, height: 60 };
  const places = { ...placesOn(viewOf(frame, text)), boundsOf: () => area };

  const operations = moveInto(frame, [text], area, places);

  expect(operations).toEqual([
    { op: 'set', object: 'text', props: { x: 1020, y: 20, parent: 'frame' } },
  ]);
});
