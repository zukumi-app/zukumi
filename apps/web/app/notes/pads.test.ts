import { kinds, type BoardObject, type DocumentView, type Id } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { newId } from '../connection/test-support';
import { objectOf } from './test-support';
import { closedPads, padBadges, type Pad } from './pads';
import { personalPads, rowSize } from './personal-pads';

const [mira, jonas] = [newId(), newId()];

function pad(change: Partial<Pad['props']> = {}): Pad {
  return objectOf('pad', { ...kinds.pad.defaults(), ...change }, { id: newId() });
}

function takenFrom(source: Pad, author: Id): BoardObject {
  return boardObject('note', { pad: source.id, author }, { id: newId() });
}

function viewOf(...objects: BoardObject[]): DocumentView {
  const all = new Map(objects.map((object) => [object.id, object]));
  return { size: all.size, get: (id) => all.get(id), ids: () => all.keys() };
}

it('NOT-09 AK3: with everything taken the person may have should close the pad for them alone', () => {
  const own = pad({ limit: 1 });
  const view = viewOf(own, takenFrom(own, mira));

  expect(closedPads(view, mira, false)).toEqual(new Set([own.id]));
  expect(closedPads(view, jonas, false)).toEqual(new Set());
});

it('NOT-09 AK4: with a personal pad should close it for everybody else', () => {
  const personal = pad({ assignee: jonas });

  expect(closedPads(viewOf(personal), mira, false)).toEqual(new Set([personal.id]));
  expect(closedPads(viewOf(personal), jonas, false)).toEqual(new Set());
});

it('NOT-09 AK4: with Incognito turned on should close personal pads and leave shared ones', () => {
  const [personal, shared] = [pad({ assignee: mira }), pad()];

  expect(closedPads(viewOf(personal, shared), mira, true)).toEqual(new Set([personal.id]));
});

it('with personal pads should name whose they are and make the own one stand out', () => {
  const [own, other, shared] = [pad({ assignee: mira }), pad({ assignee: jonas }), pad()];
  const names = new Map([
    [mira, 'Mira'],
    [jonas, 'Jonas'],
  ]);

  const badges = padBadges(viewOf(own, other, shared), mira, (id) => names.get(id) ?? null);

  expect(badges).toEqual([
    { object: own.id, corner: 'left', text: 'Mira', isStrong: true },
    { object: other.id, corner: 'left', text: 'Jonas', isStrong: false },
  ]);
});

it('NOT-09 AK4: with a pad for everybody here should lay equal ones side by side', () => {
  const source = pad({ color: 'mint', limit: 3 });
  const corner = { x: 10, y: 20 };

  const operations = personalPads(source, [{ id: mira }, { id: jonas }], {
    corner,
    view: viewOf(),
    newId,
  });

  expect(operations).toMatchObject([
    { kind: 'pad', props: { color: 'mint', limit: 3, assignee: mira, x: 10, y: 20 } },
    { kind: 'pad', props: { color: 'mint', limit: 3, assignee: jonas, y: 20 } },
  ]);
  const { width } = rowSize(source, 2);
  const [, last] = operations.flatMap((operation) =>
    operation.op === 'create' && operation.kind === 'pad' ? [operation] : [],
  );
  expect((last?.props.x ?? 0) + kinds.pad.size(source.props).width).toBe(corner.x + width);
});
