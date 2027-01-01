import { expect, it } from 'vitest';
import { captionLookOf, withCaptionLook } from './captions.ts';
import { captionField, placeOfCaption, type ConnectorProps } from './kinds/connector.ts';
import { changedObject, completeObject, boardObjectSchema, type ObjectOf } from './objects.ts';
import { acceptedBy, applyTo } from './test-support/applying.ts';
import { objectOf, testId } from './test-support/factories.ts';

const id = testId(1);
const further = testId(2);
const place = { at: 0.25, offset: -12 } as const;
const line = { textDirection: 'level', fontSize: 26, [`captions/${further}`]: place } as const;

function connector(props: Partial<ConnectorProps> = {}): ObjectOf<'connector'> {
  const object = objectOf('connector', id, { ...line, ...props });
  if (object.kind !== 'connector') throw new Error('The connector is missing');
  return object;
}

const fields = [
  ['the text every connector has', 'text'],
  ['a further text', captionField(further)],
] as const;

it.each(fields)(
  'OBJ-04 AK21: with a look of its own for %s should leave the others alone',
  (_, field) => {
    const other = field === 'text' ? captionField(further) : 'text';
    const before = connector();

    const { props } = changedObject(
      before,
      withCaptionLook(before.props, field, { fontSize: 14, textDirection: 'along' }),
    );

    expect(captionLookOf(props, field)).toEqual({ textDirection: 'along', fontSize: 14 });
    expect(captionLookOf(props, other)).toEqual({ textDirection: 'level', fontSize: 26 });
  },
);

it.each(fields)(
  'OBJ-04 AK21: with the connector changed should change only what %s does not have itself',
  (_, field) => {
    const before = connector();
    const own = changedObject(before, withCaptionLook(before.props, field, { fontSize: 14 }));

    const { props } = changedObject(own, { fontSize: 40, textDirection: 'across' });

    expect(captionLookOf(props, field)).toEqual({ textDirection: 'across', fontSize: 14 });
  },
);

it.each(fields)(
  'OBJ-04 AK21: with %s following again should leave nothing of its look',
  (_, field) => {
    const before = connector();
    const own = changedObject(
      before,
      withCaptionLook(before.props, field, { fontSize: 14, textDirection: 'along' }),
    );

    const { props } = changedObject(
      own,
      withCaptionLook(own.props, field, { fontSize: null, textDirection: null }),
    );

    expect(props).toEqual(before.props);
  },
);

it.each(fields)(
  'OBJ-04 AK21: with %s coloured by itself should say so until it follows again',
  (_, field) => {
    const before = connector();

    const own = changedObject(before, withCaptionLook(before.props, field, { ownLook: true }));
    const larger = changedObject(own, withCaptionLook(own.props, field, { fontSize: 14 }));
    const none = { ownLook: null, fontSize: null, textDirection: null };
    const back = changedObject(larger, withCaptionLook(larger.props, field, none));

    expect(captionLookOf(own.props, field)).toEqual({ textDirection: 'level', fontSize: 26 });
    expect(placeOfCaption(larger.props, field)).toMatchObject({ ownLook: true, fontSize: 14 });
    expect(back.props).toEqual(before.props);
  },
);

it('OBJ-04 AK21: with the size of the connector chosen for one text should keep it as its own', () => {
  const { props } = connector();

  expect(withCaptionLook(props, 'text', { fontSize: 26 })).toMatchObject({
    textPlace: { fontSize: 26 },
  });
});

it.each([
  ['a text that is not there', captionField(testId(9)), { fontSize: 14 }],
  ['nothing to change', captionField(further), { fontSize: null }],
])('with %s should set nothing', (_, field, change) => {
  expect(withCaptionLook(connector().props, field, change)).toEqual({});
});

it('OBJ-04 AK21: with a look of its own should be stored and read again', () => {
  const object = connector();
  const props = withCaptionLook(object.props, 'text', {
    fontSize: 14,
    textDirection: 'across',
    ownLook: true,
  });

  const { state } = acceptedBy([object], [{ op: 'set', object: id, props }]);
  const saved = state.objects.get(id);

  expect(completeObject(boardObjectSchema.parse(saved)).props).toMatchObject(props);
});

it.each([
  ['a size nobody can read', { fontSize: 1 }],
  ['a direction nobody knows', { textDirection: 'round' }],
  ['a look that is neither its own nor missing', { ownLook: false }],
])('OBJ-04 AK21: with %s should refuse it', (_, look) => {
  const props = { [`captions/${further}`]: { ...place, ...look } };

  const { result } = applyTo([connector()], [{ op: 'set', object: id, props }]);

  expect(result.status).toBe('rejected');
});
