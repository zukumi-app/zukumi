import { expect, it } from 'vitest';
import { boardObject, inCharge } from '../board/test-support';
import { aboutObject, peopleIn, titleOf } from './about';
import { fieldsOf } from './words';
import { linesOf } from './object-words';

/** Shows keys and values instead of a language. */
const text = (key: string, values: Record<string, string | number> = {}): string =>
  [key, ...Object.values(values)].join(' ');
const nothing = {
  holder: null,
  author: null,
  votes: null,
  person: null,
  dayOf: (day: string) => `day ${day}`,
};

it('BAR-02 AK1: with a note should name colour, state, votes and who has written it', () => {
  const note = boardObject('note', { color: 'mint', locked: true, protected: true });

  const about = aboutObject(note, { ...nothing, author: 'Mira', votes: '2 votes' }, text);

  expect(about).toBe(
    'board.describe.by kind.note, color.mint, selection.locked, selection.protected, 2 votes Mira',
  );
});

it('BAR-02 AK1: with a card on a kanban board should name what holds it', () => {
  const holder = boardObject('kanban', {}, { text: 'Umzug' });

  expect(aboutObject(boardObject('card'), { ...nothing, holder }, text)).toContain(
    'outline.within Umzug',
  );
});

it('BAR-02 AK1: with a card should say that it is done and when it is due', () => {
  const card = boardObject('card', { color: 'mint', done: true, due: '2026-05-03' });

  expect(aboutObject(card, nothing, text)).toBe(
    'board.describe.due board.describe.done kind.card, color.mint day 2026-05-03',
  );
});

it('BAR-02 AK1: with a figure should name whom it stands for', () => {
  const figure = boardObject('person_figure', { person: 'mira' });

  expect(peopleIn(figure)).toEqual(['mira']);
  expect(aboutObject(figure, { ...nothing, person: 'Mira' }, text)).toBe(
    'board.describe.figure Mira',
  );
  expect(aboutObject(figure, nothing, text)).toBe('board.describe.unnamedFigure');
});

it('BAR-02 AK1: with a card somebody takes care of should name them', () => {
  const card = boardObject('card', { assignee: 'jonas' });

  expect(peopleIn(card)).toEqual(['jonas']);
  expect(aboutObject(card, { ...nothing, person: 'Jonas' }, text)).toMatch(
    /^board\.describe\.assigned .* Jonas$/,
  );
  expect(aboutObject(card, nothing, text)).not.toContain('board.describe.assigned');
});

it('BAR-02 AK1: with several people who take care of a card should know all of them', () => {
  const [jonas, mira] = [crypto.randomUUID(), crypto.randomUUID()];
  const card = boardObject('card', { assignee: jonas, ...inCharge(mira) });

  expect(peopleIn(card)).toEqual([jonas, mira]);
});

it('BAR-01 AK3: with a hidden note should tell nothing but that, whatever is known about it', () => {
  const sheet = boardObject('hidden_sheet', { locked: true }, { text: 'Geheim' });
  const known = {
    ...nothing,
    holder: boardObject('kanban'),
    author: 'Mira',
    votes: '2 votes',
    person: 'Jonas',
  };

  expect(aboutObject(sheet, known, text)).toBe('kind.hidden_sheet');
  expect(titleOf(sheet, text)).toBe('kind.hidden_sheet');
  expect(linesOf(sheet, text)).toEqual([]);
  expect(fieldsOf(sheet)).toEqual([]);
});
