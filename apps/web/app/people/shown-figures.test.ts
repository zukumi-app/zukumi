import type { Portrait } from '@zukumi/engine';
import type { DocumentView } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { expect, it, vi } from 'vitest';
import { boardObject, inCharge, viewOf } from '../board/test-support';
import { areSameFigures, figureInFile, shownFigures } from './shown-figures';

const person = (id: string): PersonRef => ({ id, name: id, color: 'ocean', label: null });
const objects = ['mira', 'tom', 'gone'].map((account) =>
  boardObject('person_figure', { person: account }),
);
const view: DocumentView = {
  size: objects.length,
  get: (id) => objects.find((object) => object.id === id),
  ids: () => objects.map(({ id }) => id).values(),
};
const load = vi.fn<Portrait['load']>();
const words = {
  nameOf: ({ name }: PersonRef) => String(name),
  portraitOf: ({ id }: PersonRef): Portrait | null => (id === 'mira' ? { key: id, load } : null),
};
const known = (account: string) => (account === 'gone' ? null : person(account));

it('WRK-09 AK3: with somebody away should only tell that they are not here', () => {
  const shown = shownFigures(view, [person('mira')], known, words);

  expect(shown.get('mira')).toEqual({
    ...{ label: 'mira', initials: 'M', picture: { key: 'mira', load } },
    ...{ color: 'ocean', isHere: true },
  });
  expect(shown.get('tom')).toEqual({
    ...{ label: 'tom', initials: 'T', picture: null },
    ...{ color: 'ocean', isHere: false },
  });
});

it('WRK-09 AK1: with somebody here who has no figure yet should already know their colour', () => {
  const shown = shownFigures(view, [person('new')], known, words);

  expect(shown.get('new')).toMatchObject({ initials: 'N', color: 'ocean', isHere: true });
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
  'WRK-09 AK3: with a %s should keep the circle with nothing that tells who it was',
  (label) => {
    const shown = shownFigures(view, [], (id) => ({ ...person(id), label }), words);

    expect(shown.get('mira')).toMatchObject({
      ...{ initials: '', picture: null, color: null, isHere: false },
    });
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

it('WRK-09 AK4: with another picture of somebody should notice the difference', () => {
  const portraitOf = (): Portrait => ({ key: 'other', load });

  const before = shownFigures(view, [], known, words);

  expect(areSameFigures(before, shownFigures(view, [], known, { ...words, portraitOf }))).toBe(
    false,
  );
});

it('WRK-09 AK4: with a person in a file should keep nothing but the initials and the colour', () => {
  const mira = shownFigures(view, [person('mira')], known, words).get('mira');

  expect(figureInFile(mira)).toMatchObject({
    ...{ label: '', initials: 'M', picture: null, isHere: false },
  });
  expect(figureInFile(undefined)).toBeNull();
});

it('WRK-09 AK8: with several people in charge of a note should know the circle of each', () => {
  const [ada, ben] = [crypto.randomUUID(), crypto.randomUUID()];

  const shown = shownFigures(viewOf(boardObject('note', inCharge(ada, ben))), [], known, words);

  expect([...shown.keys()]).toEqual([ada, ben]);
});
