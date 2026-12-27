import { expect, it } from 'vitest';
import { settingsFrom, startWarnings, type StartChoice } from './start-choice';

const view = { x: 0, y: 0, width: 800, height: 600 };
const usual: StartChoice = { place: 'board', minutes: null, names: 'shown', others: 'sheets' };

it('WRK-04 AK1: with the usual choice should go on everywhere on the board without a limit', () => {
  expect(settingsFrom(usual, view)).toEqual({
    center: { x: 400, y: 300 },
    area: { type: 'board' },
    durationMs: null,
    names: 'shown',
    others: 'sheets',
    look: null,
  });
});

it('with only the visible part chosen should take place there', () => {
  expect(settingsFrom({ ...usual, place: 'view' }, view).area).toEqual({
    type: 'view',
    rect: view,
  });
});

it('with a frame should take place there', () => {
  expect(settingsFrom({ ...usual, place: 'frame' }, view).area).toEqual({
    type: 'frame',
    frame: 'frame',
  });
});

it('with five minutes should last as long', () => {
  expect(settingsFrom({ ...usual, minutes: 5 }, view).durationMs).toBe(300_000);
});

it('WRK-05 AK3: with an anonymous round should show only the number and one look for all', () => {
  expect(settingsFrom({ ...usual, names: 'anonymous' }, view)).toMatchObject({
    others: 'count',
    look: { format: 'normal', scale: 1, color: 'straw' },
  });
});

it('WRK-05 AK4: with three people should warn that an anonymous writer can be guessed', () => {
  const warnings = startWarnings({ names: 'anonymous' }, { present: 3, cannotWrite: 0, frames: 1 });

  expect(warnings).toEqual(['smallGroup']);
});

it('WRK-05 AK4: with several frames should warn that groups can be told apart', () => {
  const warnings = startWarnings({ names: 'anonymous' }, { present: 4, cannotWrite: 0, frames: 2 });

  expect(warnings).toEqual(['severalFrames']);
});

it('with names shown should not warn', () => {
  const warnings = startWarnings({ names: 'shown' }, { present: 1, cannotWrite: 0, frames: 3 });

  expect(warnings).toEqual([]);
});
