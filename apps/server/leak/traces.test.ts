import { createHash } from 'node:crypto';
import { emptyTextField } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { expect, it } from 'vitest';
import { Doc, encodeStateAsUpdate } from 'yjs';
import { numbersOf, shapesOf } from './support/shapes.ts';
import { tracesOf, withoutOwnId } from './support/traces.ts';
import { richText } from '../test/support/changes.ts';

const secret = 'Quorvex blimsaat trundelpfiff';
const note = '00000000-0000-4000-8000-000000000001';

it.each([
  ['the whole secret', JSON.stringify({ content: richText(secret) })],
  ['eight characters of it', '{"title":"... x BLIMSAAT ..."}'],
  [
    'an encoded text',
    JSON.stringify({ update: textUpdateFrom(richText(secret), emptyTextField(note)) }),
  ],
  ['a token for addresses', Buffer.from(`??${secret}`).toString('base64url')],
])('with %s should find the trace', (_case, text) => {
  expect(tracesOf(secret, [{ at: 0, channel: 'entries', text }])).toHaveLength(1);
});

it('with seven characters of the secret should find nothing', () => {
  expect(tracesOf(secret, [{ at: 0, channel: 'entries', text: '{"title":"quorvex"}' }])).toEqual(
    [],
  );
});

it.each([
  ['the id of the request', { requestId: note }, 0],
  ['another field', { requestId: 'other', board: note }, 1],
  ['the message', { requestId: 'other', message: `failed for ${note}` }, 1],
])('with an id in %s of a line of the log should find %o %d times', (_case, line, times) => {
  expect(tracesOf(note, [{ at: 0, channel: 'log', text: JSON.stringify(line) }])).toHaveLength(
    times,
  );
});

it('with an id of a request anywhere else than in the log should find it', () => {
  const text = JSON.stringify({ requestId: note });

  expect(tracesOf(note, [{ at: 0, channel: 'POST /', text }])).toHaveLength(1);
});

it.each([
  ['the own id of the answer', note, 0],
  ['another id', '00000000-0000-4000-8000-000000000002', 1],
  ['no id', null, 1],
])('with a refusal that names %s should find %o %d times', (_case, own, times) => {
  const text = withoutOwnId(JSON.stringify({ code: 'forbidden', requestId: note }), own);

  expect(tracesOf(note, [{ at: 0, channel: 'POST /', text }])).toHaveLength(times);
});

function shapeOf(text: string, channel = 'entries'): string[] {
  return shapesOf([{ at: 0, channel, text }]);
}

/** A text as the server saves and sends it. */
function writtenIn(session: number, text: string): string {
  const doc = new Doc();
  doc.clientID = session;
  doc.getText('text').insert(0, text);
  return JSON.stringify({ state: Buffer.from(encodeStateAsUpdate(doc)).toString('base64') });
}

function answerWith(length: number, body: object, encoding: [string, string][] = []): string {
  const headers = [...encoding, ['content-length', String(length)]];
  return `200 ${JSON.stringify(headers)} ${JSON.stringify(body)}`;
}

const gzip: [string, string][] = [['content-encoding', 'gzip']];
const metrics = (line: string): string => `200 [] # HELP a Text.\n${line}\n`;
const workshop = (more: object): string => JSON.stringify({ state: { agenda: null }, ...more });
const presence = (list: string, pointer: object | null): string =>
  JSON.stringify({
    joined: [],
    changed: [],
    [list]: [{ connection: note, presence: { pointer } }],
  });
const deletedStep = (id: string, hashed = id): string =>
  JSON.stringify({
    ids: [id],
    fingerprint: createHash('sha256').update(hashed).digest('hex'),
  });
const people = (...names: string[]): string => JSON.stringify({ joined: names });

it.each([
  [
    'ids and times',
    'entries',
    JSON.stringify({ id: note, at: '2026-12-23T10:00:02.000Z' }),
    JSON.stringify({ id: note.replace('1', '2'), at: '2026-12-23T10:00:03.000Z' }),
  ],
  ['the order of a list', 'entries', '[{"id":1},{"id":2}]', '[{"id":2},{"id":1}]'],
  ['the compressed size', 'GET /', answerWith(400, {}, gzip), answerWith(401, {}, gzip)],
  ['how many people are reported at once', 'presence', people('Emil'), people('Emil', 'Emil')],
  ['how many notes there are by then', 'round_progress', '{"done":0}', '{"done":1}'],
  ['the secret of a link', 'POST /', '{"token":"abc"}', '{"token":"xyz"}'],
  ['the session of a text', 'entries', writtenIn(200, 'Salad'), writtenIn(4_000_000_000, 'Salad')],
  [
    'the bundle a pointer comes with',
    'emil: presence',
    presence('joined', { x: 1 }),
    presence('changed', { x: 1 }),
  ],
  [
    'the fingerprint of random ids',
    'GET /',
    deletedStep(note),
    deletedStep(note.replace('1', '2')),
  ],
  ['durations', 'GET /health/metrics', metrics('saving_seconds 1'), metrics('saving_seconds 2')],
])('with messages that only differ in %s should see the same shape', (_, channel, one, other) => {
  expect(shapeOf(one, channel)).toEqual(shapeOf(other, channel));
});

it.each([
  ['a longer text', 'entries', '{"text":"short"}', '{"text":"a bit longer"}'],
  ['a longer saved text', 'entries', writtenIn(200, 'Salad'), writtenIn(200, 'Salads')],
  ['a text that is no message', 'entries', 'short', 'a bit longer'],
  ['a longer list', 'entries', '{"parts":[1]}', '{"parts":[1,1]}'],
  ['one more property', 'entries', '{"a":1}', '{"a":1,"b":1}'],
  ['another size of the answer', 'GET /', answerWith(20, {}), answerWith(21, {})],
  [
    'a longer text in a compressed answer',
    'GET /',
    answerWith(9, ['x'], gzip),
    answerWith(9, ['xx'], gzip),
  ],
  ['a longer text on the bus', 'bus people', 'publish a {"b":"x"}', 'publish a {"b":"xx"}'],
  ['a longer text in a report', 'presence', people('Emil'), people('Emilia')],
  ['the length of a text in a report', 'presence', '{"characters":5}', '{"characters":500}'],
  ['the length of a text as a number of people', 'round_progress', '{"done":5}', '{"done":500}'],
  [
    'a list as long as a text',
    'presence',
    people('Emil'),
    people(...Array<string>(500).fill('Emil')),
  ],
  [
    'a pointer at another place',
    'presence',
    presence('joined', { x: 1 }),
    presence('joined', { x: 2 }),
  ],
  [
    'nobody pointing in another list',
    'presence',
    presence('joined', null),
    presence('changed', null),
  ],
  ['no pointer', 'presence', presence('changed', { x: 1 }), presence('changed', null)],
  ['a fingerprint of other ids', 'GET /', deletedStep(note), deletedStep(note, 'another')],
  ['a longer secret of a link', 'POST /', '{"token":"abc"}', '{"token":"abcd"}'],
  ['another number of the operation', 'GET /health/metrics', metrics('a 1'), metrics('a 2')],
  ['something beside the workshop', 'workshop', workshop({}), workshop({ characters: 5 })],
  ['spaces around the content', 'entries', '{"a":1}', '{"a":1     }'],
  [
    'a bigger answer behind the compression',
    'GET /',
    answerWith(9, {}, gzip),
    `${answerWith(9, {}, gzip)}     `,
  ],
])('with %s should see another shape', (_, channel, one, other) => {
  expect(shapeOf(one, channel)).not.toEqual(shapeOf(other, channel));
});

it('with a change of the workshop should see the same in the answer as in the message', () => {
  const state = { agenda: null, version: 2 };

  const answer = shapeOf(`200 [] ${JSON.stringify(state)}`, 'mira: PATCH /');

  expect(answer).toEqual(expect.arrayContaining(['workshop: .version 2']));
  expect(shapeOf(JSON.stringify({ state }), 'emil: workshop')).toContain('workshop: .version 2');
});

it('with a pointer in a report on the bus should see the same as in a bundle', () => {
  const text = (list: string): string => presence(list, { x: 1 });

  expect(shapeOf(text('people'), 'bus people')).toEqual(
    expect.arrayContaining(['bus presence: <any report>.presence.pointer.x 1']),
  );
  expect(shapeOf(text('changed'), 'bus presence')).toContain(
    'bus presence: <any report>.presence.pointer.x 1',
  );
});

it('with the same message twice should count it twice, but not a regular report', () => {
  const heard = ['mira: entries', 'mira: entries', 'emil: entries', 'mira: presence'].map(
    (channel) => ({ at: 1, channel, text: '{}' }),
  );

  expect(numbersOf(heard)).toEqual(['emil: entries: 1 times', 'mira: entries: 2 times']);
});
