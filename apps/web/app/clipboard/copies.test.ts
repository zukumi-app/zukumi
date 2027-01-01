import type { BoardObject, DocumentView, Id } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { copiesInTurns, copiesOf, type Copies, type CopyOptions } from './copies';

const id = (number: number): Id => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

function viewOf(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (key) => byId.get(key), ids: () => byId.keys() };
}

function options(view: DocumentView, by = { x: 0, y: 0 }): CopyOptions {
  let next = 100;
  const newId = (): Id => {
    next += 1;
    return id(next);
  };
  return { view, by, above: 'V00000', newId, heightOf: () => undefined };
}

const from = boardObject('shape', {}, { id: id(1), text: 'From' });
const to = boardObject('shape', { x: 400 }, { id: id(2) });
const free = { anchor: null, x: 0, y: 0 };
const connector = boardObject(
  'connector',
  { start: { ...free, object: from.id }, end: { ...free, object: to.id } },
  { id: id(3) },
);

it('ZFL-16 AK1: with a connector between the objects should connect the copies', () => {
  const objects = [from, to, connector];

  const { operations, select } = copiesOf(objects, options(viewOf(...objects)));

  const created = operations.filter(({ op }) => op === 'create');
  const copy = created.find(
    (operation) => operation.op === 'create' && operation.kind === 'connector',
  );
  expect(created).toHaveLength(3);
  expect(copy).toMatchObject({
    props: { start: { object: select[0] }, end: { object: select[1] } },
  });
});

it('ZFL-16 AK1: with an object copied should take its text along and lie above', () => {
  const { operations, texts, select } = copiesOf([from], options(viewOf(from), { x: 20, y: 20 }));

  expect(operations.map(({ op }) => op)).toEqual(['create', 'text']);
  expect(operations[0]).toMatchObject({ props: { x: 20, y: 20 } });
  expect(texts).toMatchObject([{ object: select[0], field: 'text' }]);
});

it('ZFL-16 AK1: with several objects copied should name the lowest one and its copy', () => {
  const above = boardObject('shape', { order: 'V00001' }, { id: id(2) });

  const { pair, operations } = copiesOf([above, from], options(viewOf(from, above)));

  expect(pair?.original).toBe(from.id);
  expect(operations.find(({ op }) => op === 'text')).toMatchObject({ object: pair?.copy });
});

it('OBJ-05 AK1: with a copy placed in a frame should belong to it', () => {
  const frame = boardObject('frame', { x: 1000, y: 0 }, { id: id(9) });

  const { operations } = copiesOf([from], options(viewOf(from, frame), { x: 1100, y: 100 }));

  expect(operations[0]).toMatchObject({ props: { parent: frame.id } });
});

it('OBJ-05 AK1: with a copy shown higher than its frame should belong to nothing', () => {
  const frame = boardObject('frame', { x: 1000, y: 0, height: 300 }, { id: id(9) });
  const text = boardObject('text', { x: 0, y: 0, width: 100 }, { id: id(10), text: 'Many words' });
  const person = boardObject('person_figure', { order: 'V00000' }, { id: id(11) });
  const heightOf = ({ id: shown }: BoardObject) => (shown === text.id ? 400 : 50);

  const { operations } = copiesOf([person, text], {
    ...options(viewOf(person, text, frame), { x: 1100, y: 100 }),
    heightOf,
  });

  expect(operations[0]).toMatchObject({ kind: 'text', props: { parent: null } });
});

it('Q-05: with many objects copied should go through the board no more often than with one', () => {
  const objects = Array.from(Array(20).keys(), (index) =>
    boardObject('shape', { x: index * 200 }, { id: id(1000 + index) }),
  );
  const timesFor = (copied: readonly BoardObject[]): number => {
    const view = viewOf(...objects);
    let times = 0;
    const ids = () => {
      times += 1;
      return view.ids();
    };
    copiesOf(copied, options({ ...view, ids }));
    return times;
  };

  expect(timesFor(objects)).toBe(timesFor(objects.slice(0, 1)));
});

/** Every update names a random session of its own. What it writes is in the texts as well. */
function withoutSessions({ operations, ...copies }: Copies): Copies {
  const update = '';
  return {
    ...copies,
    operations: operations.map((each) => (each.op === 'text' ? { ...each, update } : each)),
  };
}

it('Q-05: with copies made in turns should have the same as at once', async () => {
  const objects = [from, to, connector];
  const view = viewOf(...objects);

  const copies = await copiesInTurns(objects, options(view));

  expect(withoutSessions(copies)).toEqual(withoutSessions(copiesOf(objects, options(view))));
});

it('with a frame copied should select the frame and not its content', () => {
  const frame = boardObject('frame', {}, { id: id(9) });
  const held = boardObject('shape', { x: 10, y: 10, parent: frame.id }, { id: id(1) });

  const { operations, select } = copiesOf([frame, held], options(viewOf(frame, held)));

  expect(operations).toHaveLength(2);
  expect(select).toHaveLength(1);
});
