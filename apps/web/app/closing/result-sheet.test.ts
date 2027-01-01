import type { BoardObject, Id, PropsByKind } from '@zukumi/model';
import type { VoteInfo } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { isEmptySheet, resultSheetOf, type ResultSheet } from './result-sheet';
import { boardObject, viewOf } from '../board/test-support';

const nothingHidden = () => false;

function voteOn(votes: Record<Id, number>, frame: Id | null = null): VoteInfo {
  const ranking = Object.entries(votes).map(([object, count]) => ({ object, votes: count }));
  return {
    ...{ id: 'v', question: 'Was zuerst?', perPerson: 3, perObject: 1, guestsMayVote: false },
    ...{ remainingMs: null, endsAt: null, frame },
    result: { ranking, voters: 8 },
  };
}

function sheetOf(objects: BoardObject[], vote: VoteInfo | null = null): ResultSheet {
  return resultSheetOf({ view: viewOf(...objects), vote, isHidden: nothingHidden });
}

const note = (id: Id, text: string, props: Partial<PropsByKind['note']> = {}): BoardObject =>
  boardObject('note', props, { id, text });
const card = (id: Id, text: string, props: Partial<PropsByKind['card']> = {}): BoardObject =>
  boardObject('card', { assignee: null, due: null, done: false, ...props }, { id, text });

it('WRK-12 AK2: with a vote should show the notes themselves, most votes first', () => {
  const objects = [
    note('a', 'Holz\nbestellen', { color: 'mint' }),
    note('b', 'Leim', { color: 'sky' }),
  ];

  const { question, voters, chosen } = sheetOf(objects, voteOn({ a: 2, b: 5 }));

  expect({ question, voters }).toEqual({ question: 'Was zuerst?', voters: 8 });
  expect(chosen).toEqual([
    { id: 'b', text: 'Leim', color: 'sky', votes: 5 },
    { id: 'a', text: 'Holz bestellen', color: 'mint', votes: 2 },
  ]);
});

it('WRK-12 AK2: with a tie on the third place should show everybody who shares it', () => {
  const objects = ['a', 'b', 'c', 'd', 'e'].map((id) => note(id, id));

  const { chosen } = sheetOf(objects, voteOn({ a: 9, b: 7, c: 4, d: 4, e: 1 }));

  expect(chosen.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd']);
});

it('WRK-12 AK2: with more equal notes than there is room should say how many are missing', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const votes = voteOn(Object.fromEntries(ids.map((id) => [id, 1])));

  const { chosen, moreChosen } = sheetOf(
    ids.map((id) => note(id, id)),
    votes,
  );

  expect([chosen.length, moreChosen]).toEqual([6, 2]);
});

it('WRK-12 AK2: with a vote that is still open should leave it out', () => {
  const vote = { ...voteOn({}), result: null };

  const { question, voters, chosen } = sheetOf([note('a', 'Holz')], vote);

  expect({ question, voters, chosen }).toEqual({ question: null, voters: null, chosen: [] });
});

it('WRK-12 AK2: with open cards should list them by day, and without the ones that are done', () => {
  const objects = [
    card('a', 'Raum anfragen'),
    card('b', 'Teile bestellen', { due: '2027-01-19', assignee: 'p' }),
    card('c', 'Liste schreiben', { due: '2027-01-12' }),
    card('d', 'Aufräumen', { done: true }),
  ];

  expect(sheetOf(objects).steps).toEqual([
    { id: 'c', text: 'Liste schreiben', assignees: [], due: '2027-01-12' },
    { id: 'b', text: 'Teile bestellen', assignees: ['p'], due: '2027-01-19' },
    { id: 'a', text: 'Raum anfragen', assignees: [], due: null },
  ]);
});

it('WRK-12 AK2: with a note somebody takes care of should count it as a next step', () => {
  const objects = [note('a', 'Tor ölen', { assignee: 'p' }), note('b', 'Holz')];

  expect(sheetOf(objects).steps.map(({ id }) => id)).toEqual(['a']);
});

it('WRK-12 AK2: with more steps than there is room should say how many are missing', () => {
  const objects = Array.from({ length: 23 }, (_, index) => card(String(index), 'Tor ölen'));

  const { steps, moreSteps } = sheetOf(objects);

  expect([steps.length, moreSteps]).toEqual([20, 3]);
});

it('WRK-12 AK2: with empty notes, cards and frames should leave them out', () => {
  const objects = [
    boardObject('frame', {}, { id: 'f', text: 'Leer' }),
    note('a', ' ', { parent: 'f' }),
    card('b', ''),
  ];

  const sheet = sheetOf(objects, voteOn({ a: 3 }));

  expect(sheet.notes).toBe(0);
  expect(isEmptySheet(sheet)).toBe(true);
});

it('WRK-12 AK2: with a vote in a frame should say where its notes are', () => {
  const objects = [
    boardObject('frame', {}, { id: 'f', text: 'Ideen' }),
    boardObject('stack', { parent: 'f' }, { id: 's' }),
    note('a', 'Holz', { parent: 'f' }),
    note('b', 'Leim', { parent: 's' }),
    note('c', 'daneben'),
  ];

  const { frame, notes } = sheetOf(objects, voteOn({ a: 1 }, 'f'));

  expect({ frame, notes }).toEqual({ frame: { title: 'Ideen', notes: 2 }, notes: 3 });
});

it('WRK-12 AK2: without votes should name the frames that have something in them', () => {
  const objects = [
    boardObject('frame', { position: 'a' }, { id: 'f', text: 'Ideen' }),
    boardObject('frame', { position: 'b' }, { id: 'g', text: 'Leer' }),
    note('a', 'Holz', { parent: 'f' }),
  ];

  expect(sheetOf(objects).frames).toEqual([{ id: 'f', title: 'Ideen', texts: 1 }]);
});
