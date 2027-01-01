import type { BoardObject, DocumentView, Id } from '@zukumi/model';
import { expect, it } from 'vitest';
import { summaryOf } from './summary';
import { boardObject, savedWith } from '../board/test-support';

interface Values {
  readonly text?: string;
  readonly parent?: Id;
  readonly props?: object;
}

function object(
  id: Id,
  kind: BoardObject['kind'],
  { text = '', parent, props = {} }: Values = {},
): BoardObject {
  // Every kind takes what it knows of it.
  const made = boardObject(kind, { parent: parent ?? null }, { id, text });
  return savedWith(made, { color: 'mint', position: id, ...props });
}

function viewOf(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((one) => [one.id, one]));
  return { size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() };
}

const noVotes: ReadonlyMap<Id, number> = new Map();

it('WRK-12 AK2: with frames should list them in their order, with the texts in each', () => {
  const view = viewOf(
    object('g', 'frame', { text: 'Zweiter' }),
    object('f', 'frame', { text: 'Erster' }),
    object('a', 'note', { text: 'Holz', parent: 'f' }),
    object('k', 'kanban', { parent: 'f' }),
    object('c', 'card', { text: 'Dach', parent: 'k' }),
    object('b', 'note', { text: 'daneben' }),
  );

  expect(summaryOf(view, noVotes).frames).toEqual([
    { id: 'f', title: 'Erster', texts: 2 },
    { id: 'g', title: 'Zweiter', texts: 0 },
  ]);
});

it('WRK-12 AK2: with a frame within another should count its texts in both', () => {
  const view = viewOf(
    object('f', 'frame', { text: 'Outer' }),
    object('g', 'frame', { text: 'Inner', parent: 'f' }),
    object('a', 'note', { text: 'Holz', parent: 'f' }),
    object('b', 'note', { text: 'Leim', parent: 'g' }),
  );

  expect(summaryOf(view, noVotes).frames.map(({ id, texts }) => [id, texts])).toEqual([
    ['f', 2],
    ['g', 1],
  ]);
});

it('WRK-12 AK2: with equal votes should share a place, and leave out what got none', () => {
  const view = viewOf(
    object('a', 'note', { text: 'Holz' }),
    object('b', 'note', { text: 'Leim' }),
    object('c', 'note', { text: 'Dach' }),
    object('d', 'note', { text: 'Tor' }),
  );
  const votes = new Map([
    ['a', 1],
    ['b', 3],
    ['c', 3],
    ['d', 0],
  ]);

  expect(summaryOf(view, votes).ranking).toEqual([
    { id: 'b', name: 'Leim', votes: 3, place: 1 },
    { id: 'c', name: 'Dach', votes: 3, place: 1 },
    { id: 'a', name: 'Holz', votes: 1, place: 3 },
  ]);
});

it('WRK-12 AK2: with votes for a note that is gone should not mention it', () => {
  expect(summaryOf(viewOf(), new Map([['x', 5]])).ranking).toEqual([]);
});

it('WRK-12 AK2: with cards should name who takes care of them, and until when', () => {
  const props = { assignee: 'p', due: '2027-01-31', done: false };

  const { cards } = summaryOf(viewOf(object('c', 'card', { text: 'Dach decken', props })), noVotes);

  expect(cards).toEqual([
    { id: 'c', title: 'Dach decken', assignees: ['p'], due: '2027-01-31', done: false },
  ]);
});
