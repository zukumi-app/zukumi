import type { DocumentView } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import { areSameFigures, shownFigures } from './shown-figures';

const person = (id: string): PersonRef => ({ id, name: id, color: 'ocean', label: null });
const objects = ['mira', 'tom', 'gone'].map((account) =>
  boardObject('person_figure', { person: account }),
);
const view: DocumentView = {
  size: objects.length,
  get: (id) => objects.find((object) => object.id === id),
  ids: () => objects.map(({ id }) => id).values(),
};
const words = {
  name: ({ name }: PersonRef) => String(name),
  away: 'away',
};
const known = (account: string) => (account === 'gone' ? null : person(account));

it('WRK-09 AK3: with somebody away should say so and keep their colour', () => {
  const shown = shownFigures(view, [person('mira')], known, words);

  expect(shown.get('mira')).toEqual({ label: 'mira', remark: '', color: 'ocean', isHere: true });
  expect(shown.get('tom')).toEqual({
    label: 'tom',
    remark: 'away',
    color: 'ocean',
    isHere: false,
  });
});

it('WRK-09 AK1: with somebody here who has no figure yet should already know their colour', () => {
  const shown = shownFigures(view, [person('new')], known, words);

  expect(shown.get('new')).toEqual({ label: 'new', remark: '', color: 'ocean', isHere: true });
});

it('WRK-09 AK3: with somebody nobody knows any more should leave them out', () => {
  expect(shownFigures(view, [], known, words).has('gone')).toBe(false);
});

it('WRK-09 AK3: with somebody back should notice the difference', () => {
  const away = shownFigures(view, [], known, words);

  expect(areSameFigures(away, shownFigures(view, [], known, words))).toBe(true);
  expect(areSameFigures(away, shownFigures(view, [person('tom')], known, words))).toBe(false);
});

it.each(['former_member', 'former_guest'] as const)(
  'WRK-09 AK3: with a %s should keep the figure without a colour',
  (label) => {
    const shown = shownFigures(view, [], (id) => ({ ...person(id), label }), words);

    expect(shown.get('mira')).toMatchObject({ color: null, isHere: false });
  },
);

it('WRK-09 AK8: with somebody away in charge of a note should know their colour for the figure in the hand', () => {
  const note = boardObject('note', { assignee: 'zoe' });

  const shown = shownFigures(viewOf(note), [], known, words);

  expect(shown.get('zoe')).toMatchObject({ label: 'zoe', color: 'ocean', isHere: false });
});

it('WRK-09 AK8: with a note nobody takes care of should name nobody', () => {
  const shown = shownFigures(viewOf(boardObject('note')), [], known, words);

  expect(shown.size).toBe(0);
});
