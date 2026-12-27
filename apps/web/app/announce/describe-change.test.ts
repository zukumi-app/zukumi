import { cellField, columnTitleField, type DocumentView, type Operation } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject, withTexts } from '../board/test-support';
import { describeChange, shortText } from './describe-change';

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
  const create = { op: 'create', object: 'new', kind: 'note' } as Operation;

  expect(describeChange([create], view, boundsOf)).toEqual({
    type: 'added',
    kind: 'note',
    neighbour: 'Close the till',
  });
});

it('BAR-05 AK1: with several new objects should count them without their connectors', () => {
  const operations = ['note', 'shape', 'connector'].map(
    (kind, index) => ({ op: 'create', object: String(index), kind }) as Operation,
  );

  expect(describeChange(operations, view, boundsOf)).toEqual({ type: 'several_added', count: 2 });
});

it('OBJ-06 AK4: with a line erased in part should count it once as changed', () => {
  const operations = [
    { op: 'delete', object: 'near' },
    { op: 'create', object: 'one', kind: 'stroke' },
    { op: 'create', object: 'two', kind: 'stroke' },
  ] as Operation[];

  expect(describeChange(operations, view, boundsOf)).toEqual({ type: 'changed', count: 1 });
});

it('BAR-05 AK1: with several deleted objects should count them', () => {
  const operations: Operation[] = ['a', 'b'].map((object) => ({ op: 'delete', object }));

  expect(describeChange(operations, view, boundsOf)).toEqual({ type: 'deleted', count: 2 });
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

it.each([
  [
    'swimlanes',
    withTexts(
      boardObject('lanes', {
        'lanes/later': { rank: 'W', size: 200 },
        'lanes/first': { rank: 'V', size: 200 },
      }),
      { 'title/later': 'Garden', 'title/first': 'House' },
    ),
  ],
  [
    'a kanban board',
    withTexts(
      boardObject('kanban', {
        'columns/later': { rank: 'W', width: 264 },
        'columns/first': { rank: 'V', width: 264 },
      }),
      { [columnTitleField('later')]: 'Garden', [columnTitleField('first')]: 'House' },
    ),
  ],
  [
    'a table',
    withTexts(
      boardObject('table', {
        'rows/only': { rank: 'V', height: 48 },
        'columns/later': { rank: 'W', width: 90 },
        'columns/first': { rank: 'V', width: 90 },
      }),
      { [cellField('only', 'later')]: 'Garden', [cellField('only', 'first')]: 'House' },
    ),
  ],
])(
  'BAR-01 AK1: with %s without a title should name it by the first text in it',
  (_case, object) => {
    expect(shortText(object)).toBe('House');
  },
);

it('OBJ-13 AK1, BAR-01 AK1: with swimlanes that have a title should name them by that', () => {
  const lanes = boardObject('lanes', { 'lanes/only': { rank: 'V', size: 200 } }, { text: 'Move' });

  expect(shortText(withTexts(lanes, { 'title/only': 'House' }))).toBe('Move');
});

it.each([
  [{ locked: true }, 'locked'],
  [{ locked: false }, 'unlocked'],
  [{ protected: true }, 'protected'],
  [{ protected: false }, 'unprotected'],
  [{ x: 5 }, 'changed'],
])('ZFL-09 AK2, BAR-05 AK1: with %j set should say %s', (props, type) => {
  const operations = ['near', 'far'].map((object) => ({ op: 'set', object, props }) as Operation);

  expect(describeChange(operations, view, boundsOf)).toEqual({ type, count: 2 });
});

it('OBJ-04 AK22, BAR-01 AK1: with several texts on a connector should name it by all of them', () => {
  const id = crypto.randomUUID();
  const place = { at: 0.8, offset: 0 };
  const connector = boardObject('connector', { [`captions/${id}`]: place }, { text: 'Yes' });

  expect(shortText(withTexts(connector, { [`caption/${id}`]: 'later' }))).toBe('Yes, later');
});
