import { readFile } from 'node:fs/promises';
import { beforeAll, expect, it } from 'vitest';
import deTexts from './locales/de.json';
import enTexts from './locales/en.json';

const {
  account: deAccount,
  board: deBoard,
  boardParts: deBoardParts,
  settings: deSettings,
  sharing: deSharing,
  workshop: deWorkshop,
} = deTexts;
const {
  account: enAccount,
  board: enBoard,
  boardParts: enBoardParts,
  settings: enSettings,
  sharing: enSharing,
  workshop: enWorkshop,
} = enTexts;

/** Remarks in brackets say where a word belongs. */
const wordsOf = (cell = '') =>
  cell
    .replaceAll(/ \([^)]*\)/g, '')
    .split(', ')
    .map((word) => word.trim().toLowerCase());

/** One line of the glossary can hold several terms, in the same order in every language. */
let agreed: string[];
beforeAll(async () => {
  const path = new URL('glossary.md', import.meta.url);
  agreed = (await readFile(path, 'utf8'))
    .split('\n')
    .filter((line) => line.startsWith('| '))
    .flatMap((line) => {
      const [, german, english] = line.split('|');
      const others = wordsOf(german);
      return wordsOf(english).map((word, index) => `${word} = ${others[index] ?? ''}`);
    });
});

it.each([
  [enAccount.role.owner, deAccount.role.owner],
  [enAccount.role.admin, deAccount.role.admin],
  [enAccount.role.member, deAccount.role.member],
  [enAccount.role.guest, deAccount.role.guest],
  [enAccount.menu.administration, deAccount.menu.administration],
  [enSharing.share.rights.full, deSharing.share.rights.full],
  [enSharing.share.rights.none, deSharing.share.rights.none],
  [enBoard.kind.note, deBoard.kind.note],
  [enBoard.kind.stack, deBoard.kind.stack],
  [enBoard.kind.hidden_sheet, deBoard.kind.hidden_sheet],
  [enBoard.kind.card, deBoard.kind.card],
  [enBoard.kind.frame, deBoard.kind.frame],
  [enBoard.kind.connector, deBoard.kind.connector],
  [enBoard.kind.person_figure, deBoard.kind.person_figure],
  [enBoard.saving.keptTitle, deBoard.saving.keptTitle],
  [enBoard.zoom.map, deBoard.zoom.map],
  [enBoardParts.commands.room, deBoardParts.commands.room],
  [enBoardParts.tools.template, deBoardParts.tools.template],
  [enWorkshop.agenda.title, deWorkshop.agenda.title],
  [enWorkshop.vote.title, deWorkshop.vote.title],
  [enWorkshop.workshop.brief, deWorkshop.workshop.brief],
  [enSettings.mySpace.section.toolbar, deSettings.mySpace.section.toolbar],
  [enSettings.settings.notePaper.label, deSettings.settings.notePaper.label],
  [enWorkshop.workshop.moderator.title, deWorkshop.workshop.moderator.title],
])('SPR-07 AK1: with "%s" and "%s" should use the pair of the glossary', (english, german) => {
  expect(agreed).toContain(`${english} = ${german}`.toLowerCase());
});
