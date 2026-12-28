import type {
  BoardObject,
  DocumentView,
  ConnectorEnd,
  ObjectKind,
  PropsByKind,
  AnyObjectOf,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { alternativeOf } from './alternative';
import { boardObject } from '../board/test-support';

type Values = Record<string, string>;
const text = (key: string, values: Values = {}) => [key, ...Object.values(values)].join(' ');
const languages = { board: 'de', names: 'en' } as const;

function object<K extends ObjectKind>(
  id: string,
  kind: K,
  props: Partial<PropsByKind[K]>,
  words = '',
): AnyObjectOf<K> {
  return boardObject(kind, props, { id, text: words });
}

const endAt = (id: string | null): ConnectorEnd => ({ object: id, anchor: null, x: 0, y: 0 });

function describe(described: BoardObject, ...others: BoardObject[]) {
  const all = new Map([described, ...others].map((one) => [one.id, one]));
  const view: DocumentView = { size: all.size, get: (id) => all.get(id), ids: () => all.keys() };
  return alternativeOf(described, view, text, languages);
}

it('SVE-06 AK2: with a described image should repeat the words of its author in their language', () => {
  expect(describe(object('a', 'image', { alternative: 'Plan der Halle' }))).toEqual({
    text: 'Plan der Halle',
    language: 'de',
  });
});

it('SVE-06 AK2, SPR-01 AK1: with an image nobody has described should at least say what it is', () => {
  expect(describe(object('a', 'image', { alternative: ' ' }))).toEqual({
    text: 'kind.image',
    language: 'en',
  });
});

it('SVE-06 AK2: with a table nobody has written in should at least say what it is', () => {
  expect(describe(object('a', 'table', {}))).toEqual({ text: 'kind.table', language: 'en' });
});

it('SVE-06 AK2: with a connector should name what it connects', () => {
  const connector = object('c', 'connector', { start: endAt('a'), end: endAt('b') });

  const alternative = describe(
    connector,
    object('a', 'note', {}, 'Holz'),
    object('b', 'shape', {}),
  );

  expect(alternative).toEqual({ text: 'exporting.connector Holz kind.shape', language: 'en' });
});

it.each([
  [
    'a connector with a free end',
    object('a', 'connector', { start: endAt(null), end: endAt('a') }),
  ],
  ['a line drawn by hand', object('a', 'stroke', {})],
  ['a shape without text', object('a', 'shape', {})],
])('SVE-06 AK2: with %s should say nothing', (_, described) => {
  expect(describe(described)).toBeNull();
});
