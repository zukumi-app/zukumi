import type { BoardObject, Id } from '@zukumi/model';
import type { VoteInfo } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { arrangementOf } from '../board-file/bring-in';
import { boardObject, viewOf } from '../board/test-support';
import { resultSheetOf } from './result-sheet';
import { sheetHtml, sheetText } from './sheet-copy';
import { sheetObjects } from './sheet-objects';
import { wordsOf, type NamedPerson } from './sheet-words';

const hiddenText = 'Zwirbelkranz';
const open = 'Holz bestellen';
const writer = 'account-of-the-writer';

interface Situation {
  readonly objects: readonly BoardObject[];
  readonly vote?: Partial<Pick<VoteInfo, 'question' | 'frame'>>;
  readonly hidden?: readonly Id[];
  readonly people?: ReadonlyMap<Id, NamedPerson>;
}

/** Everything that leaves the board or comes onto it: preview, copy, objects and what is sent. */
function traces({ objects, vote = {}, hidden = [], people = new Map() }: Situation): string {
  const ranking = objects.map(({ id }) => ({ object: id, votes: 3 }));
  const view = viewOf(...objects);
  const sheet = resultSheetOf({
    view,
    vote: {
      ...{ id: 'v', question: 'Was zuerst?', perPerson: 3, perObject: 1, guestsMayVote: false },
      ...{ remainingMs: null, endsAt: null, frame: null },
      ...vote,
      result: { ranking, voters: 2 },
    },
    isHidden: (id) => hidden.includes(id),
  });
  const text = (key: string, values: Record<string, string | number> = {}): string =>
    [key, ...Object.values(values)].join(' ');
  const words = wordsOf(
    sheet,
    { text, day: (day) => day.toISOString() },
    { board: 'Reparaturtag', today: new Date(0), people },
  );
  const placed = sheetObjects(words, (person) => people.has(person));
  const sent = arrangementOf(placed)({ view, freePlace: () => ({ x: 0, y: 0 }) });
  return JSON.stringify([words, sheetHtml(words), sheetText(words), placed, sent]);
}

const visible = boardObject('note', { author: writer }, { id: 'open', text: open });

it('WRK-13 AK2: with a hidden frame should tell neither its title nor its contents', () => {
  const objects = [
    visible,
    boardObject('frame', { isVeiled: true }, { id: 'f', text: hiddenText }),
    boardObject('kanban', { parent: 'f' }, { id: 'k' }),
    boardObject('note', { parent: 'f', assignee: 'p' }, { id: 'n', text: hiddenText }),
    boardObject('card', { parent: 'k', done: false }, { id: 'c', text: hiddenText }),
  ];

  const found = traces({ objects });

  expect(found).toContain(open);
  expect(found).not.toContain(hiddenText);
});

it('WRK-13 AK2: with a vote in a hidden frame should not tell its question', () => {
  const objects = [
    visible,
    boardObject('frame', { isVeiled: true }, { id: 'f', text: hiddenText }),
  ];

  const found = traces({ objects, vote: { question: hiddenText, frame: 'f' } });

  expect(found).not.toContain(hiddenText);
});

it('WRK-13 AK2: with a vote in a frame within a hidden one should not tell its question', () => {
  const objects = [
    visible,
    boardObject('frame', { isVeiled: true }, { id: 'f', text: hiddenText }),
    boardObject('frame', { parent: 'f' }, { id: 'inner', text: hiddenText }),
  ];

  const found = traces({ objects, vote: { question: hiddenText, frame: 'inner' } });

  expect(found).not.toContain(hiddenText);
});

it('with own notes nobody else sees yet should leave them out', () => {
  const objects = [visible, boardObject('note', { assignee: 'p' }, { id: 'n', text: hiddenText })];

  const found = traces({ objects, hidden: ['n'] });

  expect(found).toContain(open);
  expect(found).not.toContain(hiddenText);
});

it('with hidden notes of others should not even count them', () => {
  const without = traces({ objects: [visible] });
  const sheets = [boardObject('hidden_sheet', {}, { id: 'h' })];

  const words = (found: string): unknown => {
    const parsed: unknown = JSON.parse(found);
    return Array.isArray(parsed) ? parsed.slice(0, 3) : null;
  };

  expect(words(traces({ objects: [visible, ...sheets] }))).toEqual(words(without));
});

it('with names protected should tell nobody who takes care of something', () => {
  const objects = [boardObject('card', { assignee: 'account-p', done: false }, { text: open })];

  const found = traces({ objects });

  expect(found).toContain(open);
  expect(found).not.toContain('account-p');
});

it('with a note on the sheet should never tell who has written it', () => {
  const people = new Map([[writer, { name: hiddenText, color: 'ocean', picture: null }]] as const);

  const found = traces({ objects: [visible], people });

  expect(found).toContain(open);
  expect(found).not.toContain(hiddenText);
  expect(found).not.toContain(writer);
});
