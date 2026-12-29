import type { BoardObject, DocumentView } from '@zukumi/model';
import { completePreferences } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { templatesFrom } from '../toolbar/templates';
import { connectOperation, isConnectable } from './connect-objects';
import { cornerAt, endingAt, nextObject, wayToEnd, type ConnectorCreation } from './next-object';

const templates = templatesFrom(completePreferences().toolDefaults);
const from = boardObject(
  'shape',
  { variant: 'star', fill: 'mint', groups: ['g'] },
  { text: 'One' },
);

function connector(to: { x: number; y: number }): ConnectorCreation {
  const end = { object: null, anchor: null };
  return {
    op: 'create',
    object: 'c',
    kind: 'connector',
    props: {
      ...templates.connector.props,
      x: 0,
      y: 0,
      order: 'V00000',
      start: { ...end, object: from.id, x: 0, y: 0 },
      end: { ...end, ...to },
    },
  };
}

it('OBJ-04 AK4: with the same shape chosen should repeat its look without text or group', () => {
  const next = nextObject('same', from, templates);

  expect(next.props).toMatchObject({ variant: 'star', fill: 'mint', groups: [] });
  expect(next.texts).toEqual({});
});

it('OBJ-04 AK4: with a diamond chosen should keep the colours of the shape', () => {
  expect(nextObject('diamond', from, templates).props).toMatchObject({
    variant: 'diamond',
    fill: 'mint',
    height: 160,
  });
});

it('OBJ-04 AK4: with a connector from a note should offer the shape of the tool as diamond', () => {
  const note = boardObject('note');

  expect(nextObject('same', note, templates).kind).toBe('note');
  expect(nextObject('diamond', note, templates).props).toMatchObject({ variant: 'diamond' });
  expect(nextObject('text', note, templates).kind).toBe('text');
});

it.each([
  ['right', { x: 300, y: 10 }, { x: 300, y: -40 }],
  ['left', { x: -300, y: 10 }, { x: -500, y: -40 }],
  ['down', { x: 10, y: 300 }, { x: -90, y: 300 }],
  ['up', { x: 10, y: -300 }, { x: -90, y: -400 }],
])('OBJ-04 AK4: with a connector to the %s should meet the nearest side', (_way, end, corner) => {
  expect(cornerAt({ x: 0, y: 0 }, end, { width: 200, height: 100 })).toEqual(corner);
});

it('OBJ-04 AK4: with a place chosen should lead there and end at the object', () => {
  const next = boardObject('shape', { x: 50, y: 50, width: 200, height: 100 });

  expect(wayToEnd(next, connector({ x: 300, y: 0 }))).toEqual({ x: 250, y: -100 });
  expect(endingAt(connector({ x: 300, y: 0 }), 'n').props.end).toEqual({
    object: 'n',
    anchor: null,
    x: 300,
    y: 0,
  });
});

it('OBJ-04 AK6: with two objects should connect their nearest sides', () => {
  const to = boardObject('shape', { x: 400, y: 0, width: 100, height: 120 });
  const objects = new Map<string, BoardObject>([from, to].map((object) => [object.id, object]));
  const view: DocumentView = { size: 2, get: (id) => objects.get(id), ids: () => objects.keys() };
  const wanted = { id: 'c', from: from.id, to: to.id, order: 'V00000' };

  const { props } = connectOperation(
    { ...wanted, template: templates.connector },
    view,
    () => undefined,
  );

  expect(props).toMatchObject({
    start: { object: from.id, anchor: null },
    end: { object: to.id, anchor: null, x: 400, y: 60 },
  });
});

it('OBJ-04: with a connector should not connect anything to it', () => {
  expect(isConnectable(from)).toBe(true);
  expect(isConnectable(boardObject('connector'))).toBe(false);
});
