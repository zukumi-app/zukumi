import { expect, it } from 'vitest';
import type { AppliedTransaction } from '../apply.ts';
import type { Id } from '../base.ts';
import { withProps } from '../object-changes.ts';
import type { BoardObject } from '../objects.ts';
import type { Operation } from '../operations.ts';
import { emptyTextField } from '../rich-text.ts';
import type { ServerOperation } from '../server-change.ts';
import { applyTo } from '../test-support/applying.ts';
import {
  boardState,
  createNote,
  noteObject,
  objectOf,
  richText,
  testId,
} from '../test-support/factories.ts';
import { textUpdateFrom } from '../text/index.ts';
import { changesProtected } from './protection.ts';

const [frame, note, inside, other, deleted] = [
  testId(1),
  testId(2),
  testId(3),
  testId(4),
  testId(5),
];

function protectedNote(id: Id): BoardObject {
  return withProps(noteObject(id), { protected: true });
}

const content = [
  withProps(objectOf('frame', frame), { protected: true }),
  protectedNote(note),
  noteObject(inside, { parent: frame }),
  noteObject(other),
];

function resultOf(operation: Operation, right: 'edit' | 'full'): AppliedTransaction['result'] {
  const known = new Map([[deleted, protectedNote(deleted)]]);
  return applyTo(content, [operation], { right, deleted: known }).result;
}

const changes: [string, Operation][] = [
  ['move it', { op: 'set', object: note, props: { x: 5 } }],
  ['put it into a frame', { op: 'set', object: note, props: { parent: frame } }],
  ['release it', { op: 'set', object: note, props: { protected: false } }],
  ['lock it', { op: 'set', object: note, props: { locked: true } }],
  ['delete it', { op: 'delete', object: note }],
  ['turn it into a shape', { op: 'convert', object: note, kind: 'shape' }],
  [
    'write in it',
    {
      op: 'text',
      object: note,
      field: 'text',
      generation: note,
      update: textUpdateFrom(richText('Kasse'), emptyTextField(note)),
    },
  ],
  ['bring it back', { op: 'restore', object: deleted }],
  ['protect another one', { op: 'set', object: other, props: { protected: true } }],
  ['create one', createNote(testId(9), { protected: true })],
];

it.each(changes)(
  'ZFL-09 AK2: with the right to edit and a protected object should not let anybody %s',
  (_case, operation) => {
    expect(resultOf(operation, 'edit')).toMatchObject({ status: 'rejected', reason: 'protected' });
  },
);

it.each(changes)(
  'ZFL-09 AK2: with full access and a protected object should let people %s',
  (_case, operation) => {
    expect(resultOf(operation, 'full')).toMatchObject({ status: 'accepted' });
  },
);

it.each<[string, Operation]>([
  ['put something into it', { op: 'set', object: other, props: { parent: frame } }],
  ['take something out of it', { op: 'set', object: inside, props: { parent: null } }],
  ['delete something in it', { op: 'delete', object: inside }],
])('BRD-06 AK5: with a protected frame should let everybody %s', (_case, operation) => {
  expect(resultOf(operation, 'edit')).toMatchObject({ status: 'accepted' });
});

it.each<[string, boolean, ServerOperation]>([
  ['moves it', true, { op: 'set', object: note, props: { x: 5 } }],
  ['deletes it', true, { op: 'delete', object: note }],
  ['releases it', true, { op: 'put', object: noteObject(note) }],
  ['brings one back', true, { op: 'put', object: protectedNote(deleted) }],
  ['changes another one', false, { op: 'set', object: other, props: { x: 5 } }],
  ['deletes another one', false, { op: 'delete', object: other }],
  ['adds another one', false, { op: 'put', object: noteObject(testId(9)) }],
])(
  'ZFL-09 AK2: with a protected object and a change of the server that %s should answer %s',
  (_case, expected, operation) => {
    expect(changesProtected(boardState(content), [operation])).toBe(expected);
  },
);

const [holder, held, beside] = [testId(11), testId(12), testId(13)];
/** Anybody may change the frame, but not everything in it. */
const mixedFrame = [
  objectOf('frame', holder),
  withProps(noteObject(held, { parent: holder }), { protected: true }),
  noteObject(beside, { parent: holder }),
];

it.each<[string, 'accepted' | 'rejected', Operation[]]>([
  [
    'move it with its contents',
    'rejected',
    [holder, held, beside].map((object) => ({ op: 'set', object, props: { x: 50 } })),
  ],
  ['delete it alone, which sets its contents free', 'rejected', [{ op: 'delete', object: holder }]],
  [
    'delete it with its contents',
    'rejected',
    [holder, held, beside].map((object) => ({ op: 'delete', object })),
  ],
  ['resize it', 'accepted', [{ op: 'set', object: holder, props: { width: 900 } }]],
  ['move something else in it', 'accepted', [{ op: 'set', object: beside, props: { x: 50 } }]],
])(
  'ZFL-09 AK2: with a frame holding something protected, to %s should be %s',
  (_case, status, operations) => {
    const { result } = applyTo(mixedFrame, operations, { right: 'edit' });

    expect(result.status).toBe(status);
  },
);
