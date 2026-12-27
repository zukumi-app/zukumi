import { mostCaptions, type ObjectOf } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject, withTexts } from '../board/test-support';
import { captionLook, hasRoomForCaption } from './caption-bar';

type Connector = ObjectOf<'connector'>;

const place = { at: 0.5, offset: 0 };
const connector = (props: object = {}, text = ''): Connector =>
  boardObject('connector', props, { text }) as unknown as Connector;

it('OBJ-04 AK21: with nothing written on a connector should have no look to choose', () => {
  expect(captionLook([connector()])).toBeNull();
});

it('OBJ-04 AK21: with several connectors should only name what they share', () => {
  const connectors = [
    connector({ textDirection: 'along', fontSize: 24 }, 'Yes'),
    connector({ textDirection: 'level', fontSize: 24 }, 'No'),
    // Nothing is written on this one, so nobody sees how it would look.
    connector({ fontSize: 40 }),
  ];

  expect(captionLook(connectors)).toEqual({ textDirection: undefined, fontSize: 24 });
});

it.each([
  [mostCaptions - 1, true],
  [mostCaptions, false],
])('OBJ-04 AK18: with %i texts added should say whether there is room', (count, hasRoom) => {
  const entries = Array.from({ length: count }, () => [`captions/${crypto.randomUUID()}`, place]);

  expect(hasRoomForCaption(connector(Object.fromEntries(entries) as object))).toBe(hasRoom);
});

it('OBJ-04 AK22: with texts added by their field should count as written', () => {
  const id = crypto.randomUUID();
  const written = withTexts(boardObject('connector', { [`captions/${id}`]: place }), {
    [`caption/${id}`]: 'Yes',
  });

  expect(captionLook([written as unknown as Connector])).toMatchObject({ fontSize: 16 });
});
