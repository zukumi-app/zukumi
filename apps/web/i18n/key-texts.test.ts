import { readFile } from 'node:fs/promises';
import { beforeAll, expect, it } from 'vitest';
import deTexts from './locales/de.json';
import enTexts from './locales/en.json';

const {
  account: deAccount,
  administration: deAdministration,
  board: deBoard,
  boardParts: deBoardParts,
  common: deCommon,
  joining: deJoining,
  rounds: deRounds,
  sharing: deSharing,
  workshop: deWorkshop,
} = deTexts;
const {
  account: enAccount,
  administration: enAdministration,
  board: enBoard,
  boardParts: enBoardParts,
  common: enCommon,
  joining: enJoining,
  rounds: enRounds,
  sharing: enSharing,
  workshop: enWorkshop,
} = enTexts;

let table: string;
beforeAll(async () => {
  table = await readFile(new URL('key-texts.md', import.meta.url), 'utf8');
});

it('ZUG-13 AK1: with a board nobody may see should say so in the agreed words', () => {
  expect(deCommon.problem.not_found).toBe(
    'Dieses Board gibt es nicht, oder Sie haben keinen Zugriff.',
  );
});

it.each([
  [
    'English',
    { ...enBoard.commands, ...enBoardParts.commands },
    'Make room',
    'Make room, exact size …',
  ],
  [
    'German',
    { ...deBoard.commands, ...deBoardParts.commands },
    'Platz schaffen',
    'Platz schaffen, genaue Größe …',
  ],
])(
  'ZFL-14 AK7: with %s should give the tool and the entry of a number the same name',
  (_, commands, tool, entry) => {
    expect(commands.room).toBe(tool);
    expect(commands.make_room).toBe(entry);
  },
);

const promises = [
  [enAdministration.administration.deletion.goes, deAdministration.administration.deletion.goes],
  [enAdministration.administration.deletion.stays, deAdministration.administration.deletion.stays],
  [enAdministration.administration.deletion.when, deAdministration.administration.deletion.when],
  [enBoard.saving.saved, deBoard.saving.saved],
  [enBoard.saving.saving, deBoard.saving.saving],
  [enBoard.saving.reconnecting, deBoard.saving.reconnecting],
  [enBoard.saving.attention, deBoard.saving.attention],
  [enBoard.saving.cause.deleted, deBoard.saving.cause.deleted],
  [enBoard.saving.cause.forbidden, deBoard.saving.cause.forbidden],
  [enBoard.saving.cause.limit_reached, deBoard.saving.cause.limit_reached],
  [enBoard.saving.cause.protected, deBoard.saving.cause.protected],
  [enBoard.saving.cause.locked_by_round, deBoard.saving.cause.locked_by_round],
  [enBoard.saving.cause.technical, deBoard.saving.cause.technical],
  [enBoard.saving.insert, deBoard.saving.insert],
  [enBoard.saving.offline, deBoard.saving.offline],
  [enBoard.saving.overruled, deBoard.saving.overruled],
  [enBoardParts.authors.stored, deBoardParts.authors.stored],
  [enBoardParts.ended.accessTitle, deBoardParts.ended.accessTitle],
  [enBoard.board.viewOnly, deBoard.board.viewOnly],
  [enBoard.board.invitation, deBoard.board.invitation],
  [enCommon.problem.not_found, deCommon.problem.not_found],
  [enJoining.join.name, deJoining.join.name],
  [enJoining.join.join, deJoining.join.join],
  [enSharing.links.canReturn, deSharing.links.canReturn],
  [enWorkshop.vote.guestsHint, deWorkshop.vote.guestsHint],
  [enRounds.rounds.open, deRounds.rounds.open],
  [enRounds.rounds.promise.shown, deRounds.rounds.promise.shown],
  [enRounds.rounds.promise.withheld, deRounds.rounds.promise.withheld],
  [enRounds.rounds.promise.anonymous, deRounds.rounds.promise.anonymous],
  [enRounds.rounds.promise.pointers, deRounds.rounds.promise.pointers],
  [enRounds.rounds.promise.limit, deRounds.rounds.promise.limit],
  [enRounds.rounds.warning.smallGroup, deRounds.rounds.warning.smallGroup],
  [enRounds.rounds.warning.severalFrames, deRounds.rounds.warning.severalFrames],
  [enAccount.menu.signOutHidden, deAccount.menu.signOutHidden],
  [enRounds.rounds.late.single, deRounds.rounds.late.single],
  [enRounds.rounds.late.earlier, deRounds.rounds.late.earlier],
  [enRounds.rounds.progress, deRounds.rounds.progress],
  [enRounds.rounds.revealing, deRounds.rounds.revealing],
  [enWorkshop.reports.promise, deWorkshop.reports.promise],
  [enWorkshop.reports.writtenByNobody, deWorkshop.reports.writtenByNobody],
] as const;

/** The table writes singular and plural into one cell. */
function agreed(text: string): string {
  return text.replace(/^(.*) \| (.*)$/, 'One: $1. Several: $2');
}

it.each(promises)('SPR-07 AK1: with "%s" should use the agreed words', (english, german) => {
  expect(table).toContain(`| ${agreed(english)} | ${agreed(german)} |`);
});
