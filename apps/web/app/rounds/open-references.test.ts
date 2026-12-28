import {
  type BoardObject,
  type DocumentView,
  type Operation,
  creationLike,
  type PropsByKind,
  type ConnectorEnd,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { withoutHidden, withoutLoneGroups } from './open-references';

const isHidden = (id: string): boolean => id === 'hidden';
const loose = { object: null, anchor: null, x: 0, y: 0 };

function boardOf(...objects: BoardObject[]): DocumentView {
  const byId = new Map<string, BoardObject>(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() };
}

function create(object: string, props: Partial<PropsByKind['shape']>): Operation {
  return creationLike(boardObject('shape', props), object);
}

function createLine(start: ConnectorEnd, end: ConnectorEnd): Operation {
  return creationLike(boardObject('connector', { start, end }), 'line');
}

function set(object: string, props: Record<string, unknown>): Operation {
  return { op: 'set', object, props };
}

it('WRK-05 AK3: with a connector to a hidden note should create it for nobody, with all of its changes', () => {
  const operations = [
    createLine({ ...loose, object: 'hidden' }, loose),
    set('line', { bend: 0.2 }),
    create('shape', { x: 1 }),
  ];

  expect(withoutHidden(operations, isHidden)).toEqual([create('shape', { x: 1 })]);
});

it('WRK-05 AK3: with an open connector led to a hidden note should leave its end where it is', () => {
  const operations = [set('line', { end: { ...loose, object: 'hidden' }, bend: 0 })];

  expect(withoutHidden(operations, isHidden)).toEqual([set('line', { bend: 0 })]);
});

it('with nothing but a hidden note named should send nothing', () => {
  expect(withoutHidden([set('line', { end: { ...loose, object: 'hidden' } })], isHidden)).toEqual(
    [],
  );
});

it('WRK-05 AK3: with a group of one open object and hidden notes should leave the group out', () => {
  const pasted = [create('shape', { groups: ['pasted'] })];

  expect(withoutLoneGroups(pasted, boardOf())).toEqual([create('shape', { groups: [] })]);
});

it('with a group of several open objects should keep it', () => {
  const pasted = [create('one', { groups: ['pasted'] }), create('two', { groups: ['pasted'] })];
  const added = [create('three', { groups: ['known'] })];
  const member = boardObject('shape', { groups: ['known'] }, { id: 'member' });

  expect(withoutLoneGroups(pasted, boardOf())).toEqual(pasted);
  expect(withoutLoneGroups(added, boardOf(member))).toEqual(added);
});

it('WRK-05 AK3: with the only other open member leaving the group in the same step should leave the group out', () => {
  const member = boardObject('shape', { groups: ['known'] }, { id: 'member' });
  const step = [set('member', { groups: [] }), create('added', { groups: ['known'] })];

  expect(withoutLoneGroups(step, boardOf(member))).toEqual([
    set('member', { groups: [] }),
    create('added', { groups: [] }),
  ]);
});

it('WRK-05 AK3: with the same object put into the group twice should still count it once', () => {
  const step = [create('shape', { groups: ['pasted'] }), set('shape', { groups: ['pasted'] })];

  expect(withoutLoneGroups(step, boardOf())).toEqual([
    create('shape', { groups: [] }),
    set('shape', { groups: [] }),
  ]);
});

it('WRK-05 AK3: with the object leaving the group again in the same step should never name the group', () => {
  const step = [create('shape', { groups: ['pasted'] }), set('shape', { groups: [] })];

  expect(withoutLoneGroups(step, boardOf())).toEqual([
    create('shape', { groups: [] }),
    set('shape', { groups: [] }),
  ]);
});

it('with another member only moved in the same step should keep the group', () => {
  const member = boardObject('shape', { groups: ['known'] }, { id: 'member' });
  const step = [set('member', { x: 5 }), create('added', { groups: ['known'] })];

  expect(withoutLoneGroups(step, boardOf(member))).toEqual(step);
});

it('with texts and deletions in the step should leave them as they are', () => {
  const others: Operation[] = [
    { op: 'text', object: 'shape', field: 'text', generation: 'shape', update: 'AAA=' },
    { op: 'delete', object: 'old' },
  ];
  const step = [create('shape', { groups: ['pasted'] }), ...others];

  expect(withoutHidden(step, isHidden)).toEqual(step);
  expect(withoutLoneGroups(step, boardOf())).toEqual([create('shape', { groups: [] }), ...others]);
});
