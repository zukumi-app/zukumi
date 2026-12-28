import { expect, it } from 'vitest';
import { boardObject, viewOf } from '../test-support';
import { othersThan } from './objects';

const view = viewOf(
  ...['open', 'chosen', 'hidden', 'also-hidden'].map((id) => boardObject('note', {}, { id })),
);
const isHidden = (id: string): boolean => id.endsWith('hidden');

it.each([
  ['nothing', [], ['open', 'chosen']],
  ['an open note', ['chosen'], ['open']],
  ['an own hidden note', ['hidden'], ['open', 'chosen', 'also-hidden']],
])(
  'WRK-04 AK2: with %s selected should count hidden notes only beside an own one',
  (_case, selection, ids) => {
    expect(othersThan(selection, view, isHidden).map(({ id }) => id)).toEqual(ids);
  },
);
