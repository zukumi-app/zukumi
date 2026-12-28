import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { aboutObject, titleOf } from './about';
import { fieldsOf } from './words';
import { wordsOf } from './object-words';

/** Shows keys and values instead of a language. */
const text = (key: string, values: Record<string, string | number> = {}): string =>
  [key, ...Object.values(values)].join(' ');
const nothing = { holder: null, author: null, votes: null };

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

it('BAR-01 AK3: with a hidden note should tell nothing but that, whatever is known about it', () => {
  const sheet = boardObject('hidden_sheet', { locked: true }, { text: 'Geheim' });
  const known = { holder: boardObject('kanban'), author: 'Mira', votes: '2 votes' };

  expect(aboutObject(sheet, known, text)).toBe('kind.hidden_sheet');
  expect(titleOf(sheet, text)).toBe('kind.hidden_sheet');
  expect(wordsOf(sheet)).toBe('');
  expect(fieldsOf(sheet)).toEqual([]);
});
