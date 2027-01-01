import {
  cellField,
  columnTitleField,
  creationLike,
  type DocumentView,
  type Operation,
  type TableProps,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject, withTexts } from '../board/test-support';
import { describeChange, shortText } from './describe-change';

/** As the server gives them. Others do not count as entries. */
const ids = {
  first: '00000000-0000-4000-8000-000000000001',
  later: '00000000-0000-4000-8000-000000000002',
  only: '00000000-0000-4000-8000-000000000003',
};

const near = boardObject('note', { x: 220 }, { id: 'near', text: 'Close the till' });
const far = boardObject('note', { x: 900 }, { id: 'far', text: 'Label the shelves' });
const added = boardObject('note', { x: 0 }, { id: 'new' });
const objects = new Map([near, far, added].map((object) => [object.id, object]));
const view: DocumentView = {
  size: objects.size,
  get: (id) => objects.get(id),
  ids: () => objects.keys(),
};
const boundsOf = (id: string) => {
  const object = objects.get(id);
  return object === undefined ? null : { x: object.props.x, y: 0, width: 200, height: 200 };
};

it('BAR-05 AK1: with a new note should name the nearest text', () => {
  const create = creationLike(boardObject('note'), 'new');

  expect(describeChange([create], view, boundsOf)).toEqual({
    type: 'added',
    kind: 'note',
    neighbour: 'Close the till',
  });
});

it('BAR-05 AK1: with several new objects should count them without their connectors', () => {
  const operations = (['note', 'shape', 'connector'] as const).map((kind, index) =>
    creationLike(boardObject(kind), String(index)),
  );

  expect(describeChange(operations, view, boundsOf)).toEqual({ type: 'several_added', count: 2 });
});

it('OBJ-06 AK4: with a line erased in part should count it once as changed', () => {
  const operations: Operation[] = [
    { op: 'delete', object: 'near' },
    creationLike(boardObject('stroke'), 'one'),
    creationLike(boardObject('stroke'), 'two'),
  ];

  expect(describeChange(operations, view, boundsOf)).toEqual({ type: 'changed', count: 1 });
});

it('BAR-05 AK1: with several deleted objects should count them', () => {
  const operations: Operation[] = ['a', 'b'].map((object) => ({ op: 'delete', object }));

  expect(describeChange(operations, view, boundsOf)).toEqual({ type: 'deleted', count: 2 });
});

it('BAR-05 AK1, OBJ-04 AK7: with connectors deleted along should count them apart', () => {
  const deletions = ['a', 'b', 'c'].map((object): Operation => ({ op: 'delete', object }));
  const freed: Operation = { op: 'set', object: 'near', props: {} };

  expect(describeChange([freed, ...deletions], view, boundsOf, 2)).toEqual({
    type: 'deleted_with_connectors',
    ...{ count: 1, lines: 2 },
  });
});

it('BAR-05 AK1: with several properties of one object should count it once', () => {
  const operations: Operation[] = [
    { op: 'set', object: 'near', props: { x: 1 } },
    { op: 'set', object: 'near', props: { color: 'mint' } },
  ];

  expect(describeChange(operations, view, boundsOf)).toEqual({ type: 'changed', count: 1 });
});

it('with a long text should shorten it', () => {
  const text = shortText(boardObject('note', {}, { text: 'word '.repeat(30) }));

  expect(text.length).toBeLessThanOrEqual(41);
  expect(text.endsWith('…')).toBe(true);
});

it.each([
  ['a picture', '😀'],
  ['a picture of several signs', '👩‍👩‍👧'],
  ['a letter with an accent of its own', `e${String.fromCodePoint(0x301)}`],
])('with %s where a text is shortened should leave it out as a whole', (_case, character) => {
  const start = 'a'.repeat(39);

  expect(shortText(boardObject('note', {}, { text: `${start}${character} and more` }))).toBe(
    `${start}…`,
  );
});

it.each([
  [
    'the words for a picture',
    boardObject('image', { alternative: 'A red ladder' }),
    'A red ladder',
  ],
  ['a sticker', boardObject('sticker', { emoji: 'rocket' }), '🚀'],
  [
    'a link card without a title',
    boardObject('link_card', { url: 'https://www.example.com/a' }),
    'example.com',
  ],
  ['a link card with a title', boardObject('link_card', { title: 'Plan' }), 'Plan'],
])('BAR-01 AK2: with %s should name it by that', (_case, object, name) => {
  expect(shortText(object)).toBe(name);
});

const onlyRow: Pick<TableProps, `rows/${string}`> = {
  [`rows/${ids.only}`]: { rank: 'V', height: 48 },
};
const twoColumns: Pick<TableProps, `columns/${string}`> = {
  [`columns/${ids.later}`]: { rank: 'W', width: 90 },
  [`columns/${ids.first}`]: { rank: 'V', width: 90 },
};

it.each([
  [
    'swimlanes',
    withTexts(
      boardObject('lanes', {
        [`lanes/${ids.later}`]: { rank: 'W', size: 200 },
        [`lanes/${ids.first}`]: { rank: 'V', size: 200 },
      }),
      { [`title/${ids.later}`]: 'Garden', [`title/${ids.first}`]: 'House' },
    ),
  ],
  [
    'a kanban board',
    withTexts(
      boardObject('kanban', {
        [`columns/${ids.later}`]: { rank: 'W', width: 264 },
        [`columns/${ids.first}`]: { rank: 'V', width: 264 },
      }),
      { [columnTitleField(ids.later)]: 'Garden', [columnTitleField(ids.first)]: 'House' },
    ),
  ],
  [
    'a table',
    withTexts(boardObject('table', { ...onlyRow, ...twoColumns }), {
      [cellField(ids.only, ids.later)]: 'Garden',
      [cellField(ids.only, ids.first)]: 'House',
    }),
  ],
])(
  'BAR-01 AK1: with %s without a title should name it by the first text in it',
  (_case, object) => {
    expect(shortText(object)).toBe('House');
  },
);

it('with a text whose signs have a meaning should quote its words', () => {
  const lines = [
    'Summer party',
    '===',
    '> **Cake** ~~and~~ `tea`',
    '***',
    '| Who | What |',
    '| --- | :-: |',
  ];

  const text = boardObject('text', { readAs: 'markdown' }, { text: lines.join('\n') });

  expect(shortText(text)).toBe('Summer party Cake and tea Who What');
});

it('with a program should quote it with all of its signs', () => {
  const text = boardObject('text', { readAs: 'code' }, { text: 'a || b ** 2' });

  expect(shortText(text)).toBe('a || b ** 2');
});

it('OBJ-13 AK1, BAR-01 AK1: with swimlanes that have a title should name them by that', () => {
  const lanes = boardObject(
    'lanes',
    { [`lanes/${ids.only}`]: { rank: 'V', size: 200 } },
    { text: 'Move' },
  );

  expect(shortText(withTexts(lanes, { [`title/${ids.only}`]: 'House' }))).toBe('Move');
});

it.each([
  [{ locked: true }, 'locked'],
  [{ locked: false }, 'unlocked'],
  [{ protected: true }, 'protected'],
  [{ protected: false }, 'unprotected'],
  [{ x: 5 }, 'changed'],
])('ZFL-09 AK2, BAR-05 AK1: with %j set should say %s', (props, type) => {
  const operations = ['near', 'far'].map((object) => ({ op: 'set' as const, object, props }));

  expect(describeChange(operations, view, boundsOf)).toEqual({ type, count: 2 });
});

it('OBJ-04 AK22, BAR-01 AK1: with several texts on a connector should name it by all of them', () => {
  const id = crypto.randomUUID();
  const place = { at: 0.8, offset: 0 };
  const connector = boardObject('connector', { [`captions/${id}`]: place }, { text: 'Yes' });

  expect(shortText(withTexts(connector, { [`caption/${id}`]: 'later' }))).toBe('Yes, later');
});
