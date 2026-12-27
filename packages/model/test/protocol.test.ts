import { expect, it } from 'vitest';
import {
  currentProtocol,
  findBreaks,
  lastRecorded,
  pack,
  unpack,
  type Protocol,
} from './protocol.ts';

const recorded = protocol({
  type: 'object',
  properties: { type: { const: 'moved' }, seq: { type: 'integer' }, color: { enum: ['a', 'b'] } },
  required: ['type', 'seq'],
});

function protocol(moved: Protocol['schemas'][string], more: Protocol['schemas'] = {}): Protocol {
  return { version: 1, replies: ['server moved'], schemas: { 'server moved': moved, ...more } };
}

function changed(change: {
  properties?: Record<string, { type: string }>;
  required?: string[];
  without?: string;
}): Protocol {
  const { properties, required, ...rest } = recorded.schemas['server moved'] ?? {};
  const all = { ...(properties as Record<string, { type: string }>), ...change.properties };
  const left = Object.entries(all).filter(([name]) => name !== change.without);
  return protocol({
    ...rest,
    properties: Object.fromEntries(left),
    required: change.required ?? required ?? [],
  });
}

// Nothing is recorded before the first release. From then on, every break shows up here. Then the server
// has to speak both versions for a day, or the change has to become one that old tabs can cope with.
it('ZUS-06 AK1: with tabs of the released version still open should break nothing for them', () => {
  const released = lastRecorded() ?? currentProtocol();

  expect(findBreaks(released, currentProtocol())).toEqual([]);
});

it('ZUS-06 AK1: with the same protocol should find nothing', () => {
  const current = currentProtocol();

  expect(findBreaks(current, current)).toEqual([]);
});

it('ZUS-06 AK1: with the protocol written down and read again should lose nothing', () => {
  const current = currentProtocol();

  expect(unpack(pack(current))).toEqual(current);
});

it('ZUS-06 AK1: with the protocol of today should know messages of both sides and answers', () => {
  const names = Object.keys(currentProtocol().schemas);

  expect(names).toEqual(expect.arrayContaining(['server catch_up', 'client hello', 'meSchema']));
});

it('ZUS-06 AK1: with a new type of message should allow it', () => {
  const [moved = {}] = Object.values(recorded.schemas);

  expect(findBreaks(recorded, protocol(moved, { 'server waved': { type: 'object' } }))).toEqual([]);
});

it('ZUS-06 AK1: with a new property that may be missing should allow it', () => {
  expect(findBreaks(recorded, changed({ properties: { speed: { type: 'number' } } }))).toEqual([]);
});

it.each([
  ['read', ['strict'], ['strict.speed is refused by old tabs']],
  ['only sent', [], []],
])(
  'ZUS-06 AK1: with a new property in a strict schema that tabs have %s should decide by that',
  (_case, replies, findings) => {
    const strict = { type: 'object', properties: {}, additionalProperties: false };
    const before: Protocol = { version: 1, replies, schemas: { strict } };
    const now = { ...strict, properties: { speed: { type: 'number' } } };

    expect(findBreaks(before, { ...before, schemas: { strict: now } })).toEqual(findings);
  },
);

it('ZUS-06 AK1: with the protocol of today should know what tabs read', () => {
  const { replies } = currentProtocol();

  expect(replies).toEqual(
    expect.arrayContaining(['server catch_up', 'meSchema', 'boardPageSchema']),
  );
  expect(replies).not.toContain('boardCreateSchema');
});

it.each([
  ['a property gone', changed({ without: 'seq' }), 'server moved.seq is gone'],
  [
    'a property of another type',
    changed({ properties: { seq: { type: 'string' } } }),
    'server moved.seq has changed',
  ],
  [
    'a new property that has to be there',
    changed({ properties: { by: { type: 'string' } }, required: ['type', 'seq', 'by'] }),
    'server moved requires other properties',
  ],
  [
    'a property that may be missing now',
    changed({ required: ['type'] }),
    'server moved requires other properties',
  ],
  [
    'another value an old tab does not know',
    changed({ properties: { color: { enum: ['a', 'b', 'c'] } as never } }),
    'server moved.color has changed',
  ],
])('ZUS-06 AK1: with %s should name it', (_case, current, finding) => {
  expect(findBreaks(recorded, current)).toEqual([finding]);
});

it('ZUS-06 AK1: with a type of message gone should name it', () => {
  expect(findBreaks(recorded, { version: 2, replies: [], schemas: {} })).toEqual([
    'server moved is gone',
  ]);
});
