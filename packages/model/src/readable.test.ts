import { expect, it } from 'vitest';
import { boardDocumentSchema } from './objects.ts';
import { serverMessageSchema } from './protocol.ts';
import { readObjects, tolerant } from './readable.ts';
import { epoch, noteObject, testId } from './test-support/factories.ts';

const good = noteObject(testId(1));
const damaged = { ...noteObject(testId(2)), props: { x: 'left' } };
const document = { epoch, seq: 10 };

it('with nothing but valid objects should read them all and name none', () => {
  const read = readObjects(boardDocumentSchema, { ...document, objects: [good] });

  expect(read).toEqual({ ...document, objects: [good] });
});

it.each([
  ['a wrong property', damaged, testId(2)],
  ['a kind nobody knows', { ...good, id: testId(3), kind: 'hologram' }, testId(3)],
  ['no id', { kind: 'note' }, ''],
  ['nothing of an object', null, ''],
])('with an object that has %s should leave it out and name it', (_case, object, id) => {
  const read = readObjects(boardDocumentSchema, { ...document, objects: [object, good] });

  expect(read).toEqual({ ...document, objects: [good], unreadable: [id] });
});

it('with a message that brings a damaged object should read the rest of it', () => {
  const message = { type: 'catch_up', stand: { epoch, seq: 12 }, objects: [damaged], deleted: [] };

  expect(readObjects(serverMessageSchema, message)).toEqual({
    ...message,
    objects: [],
    unreadable: [testId(2)],
  });
});

it.each([
  ['a damaged number', { ...document, seq: 'ten', objects: [good, damaged] }],
  ['no list of objects', { ...document, objects: 'all' }],
  ['nothing', undefined],
])('with an answer that has %s should read nothing', (_case, value) => {
  expect(readObjects(boardDocumentSchema, value)).toBeNull();
});

it('with a schema made tolerant should read the same', () => {
  const read = tolerant(boardDocumentSchema).parse({ ...document, objects: [good, damaged] });

  expect(read).toEqual({ ...document, objects: [good], unreadable: [testId(2)] });
});

it('with a schema made tolerant should still refuse other damage', () => {
  const answer = { ...document, seq: 'ten', objects: [good, damaged] };

  expect(tolerant(boardDocumentSchema).safeParse(answer).success).toBe(false);
});
