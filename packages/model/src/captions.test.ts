import { expect, it } from 'vitest';
import type { Id } from './base.ts';
import { captionsOf } from './captions.ts';
import {
  captionField,
  mostCaptions,
  type CaptionPlace,
  type ConnectorProps,
} from './kinds/connector.ts';
import { boardObjectSchema, completeObject, type BoardObject, type ObjectOf } from './objects.ts';
import type { Operation } from './operations.ts';
import { emptyTextField, plainText } from './rich-text.ts';
import { acceptedBy, applyTo } from './test-support/applying.ts';
import { bob, objectOf, richText, testId } from './test-support/factories.ts';
import { contentUpdate } from './text/index.ts';

const connector = testId(1);
const [first, second] = [testId(2), testId(3)];

function connectorWith(captions: Readonly<Record<Id, CaptionPlace | null>> = {}): BoardObject {
  const entries = Object.entries(captions).map(([id, place]) => [`captions/${id}`, place] as const);
  const props: object = Object.fromEntries(entries);
  return objectOf('connector', connector, props);
}

function asConnector(object: BoardObject | undefined): ObjectOf<'connector'> {
  if (object?.kind !== 'connector') throw new Error('The connector is missing');
  return object;
}

/** Puts a new text on the connector, as a browser does with its first character. */
function added(caption: Id, at: number, text: string): Operation[] {
  const empty = emptyTextField(connector);
  return [
    { op: 'set', object: connector, props: { [`captions/${caption}`]: { at, offset: 0 } } },
    {
      op: 'text',
      object: connector,
      field: captionField(caption),
      generation: connector,
      update: contentUpdate(empty, richText(text)),
    },
  ];
}

/** Every text with its share of the way. */
function writtenOn(object: BoardObject | undefined): [number, string][] {
  const { props, texts } = asConnector(object);
  return captionsOf({ props, texts }).map(({ field, at }) => [
    at,
    plainText(texts[field]?.content ?? richText('missing')),
  ]);
}

it('OBJ-04 AK22: with two people adding a text to the same connector should keep both', () => {
  const one = acceptedBy([connectorWith()], added(first, 0.75, 'later'));

  const both = acceptedBy([...one.state.objects.values()], added(second, 0.25, 'earlier'), {
    actor: bob,
  });

  expect(both.result).toMatchObject({ overruled: [] });
  expect(writtenOn(both.state.objects.get(connector))).toEqual([
    [0.25, 'earlier'],
    [0.75, 'later'],
  ]);
});

it('OBJ-04 AK22: with one text moved while another is written should keep both changes', () => {
  const start = acceptedBy([connectorWith()], added(first, 0.25, 'one'));
  const move: Operation = {
    op: 'set',
    object: connector,
    props: { [`captions/${first}`]: { at: 0.4, offset: 12 } },
  };

  const moved = acceptedBy([...start.state.objects.values()], [move]);
  const written = acceptedBy([...moved.state.objects.values()], added(second, 0.75, 'two'));

  expect(writtenOn(written.state.objects.get(connector))).toEqual([
    [0.4, 'one'],
    [0.75, 'two'],
  ]);
});

it('OBJ-04 AK18: with an older connector should show its text in the middle, level as before', () => {
  const stored = objectOf('connector', connector);
  const props: Partial<ConnectorProps> = { ...asConnector(stored).props };
  delete props.textPlace;
  delete props.textDirection;
  delete props.fontSize;
  const older = {
    ...stored,
    props,
    texts: { text: { ...emptyTextField(connector), content: richText('old') } },
  };

  const read = completeObject(boardObjectSchema.parse(older));

  expect(read.props).toMatchObject({ textDirection: 'level', fontSize: 16 });
  expect(writtenOn(read)).toEqual([[0.5, 'old']]);
});

it('OBJ-04 AK18: with a text removed should take its content out of the connector', () => {
  const { state } = acceptedBy([connectorWith()], added(first, 0.5, 'gone'));

  const removed = acceptedBy(
    [...state.objects.values()],
    [{ op: 'set', object: connector, props: { [`captions/${first}`]: null } }],
  );

  const texts = removed.state.objects.get(connector)?.texts ?? {};
  expect(Object.keys(texts)).toEqual(['text']);
});

it('OBJ-04 AK18: with a text that has just been removed should not take more characters for it', () => {
  const [, writing] = added(first, 0.5, 'late');

  const { result } = acceptedBy(
    [connectorWith({ [first]: null })],
    writing !== undefined ? [writing] : [],
  );

  expect(result).toMatchObject({ overruled: [{ field: captionField(first), cause: 'deleted' }] });
});

it('OBJ-04 AK18: with as many texts as possible should refuse another one', () => {
  const places = Array.from({ length: mostCaptions }, (_, index): [Id, CaptionPlace] => [
    testId(100 + index),
    { at: 0.5, offset: 0 },
  ]);
  const full = connectorWith(Object.fromEntries(places));

  const { result } = applyTo([full], added(first, 0.5, 'one more'));

  expect(result.status).toBe('rejected');
});

it.each([
  ['beyond the end of the way', { at: 1.2, offset: 0 }],
  ['without a distance', { at: 0.5 }],
])('OBJ-04 AK19: with a place %s should refuse it', (_case, place) => {
  const { result } = applyTo(
    [connectorWith()],
    [{ op: 'set', object: connector, props: { [`captions/${first}`]: place } }],
  );

  expect(result.status).toBe('rejected');
});
