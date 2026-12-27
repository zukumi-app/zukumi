import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { offeredHiding } from './offered-hiding';

const frame = boardObject('frame', {}, { id: 'frame' });
const veiled = boardObject('frame', { isVeiled: true }, { id: 'frame' });
const note = boardObject('note', {}, { id: 'note' });
const sheet = boardObject('hidden_sheet', {}, { id: 'sheet' });
const nobody = { mayHide: false, own: new Set<string>() };

it.each([
  ['a frame', [frame]],
  ['a single object', [note]],
])('WRK-13 AK1: with %s and the right to moderate should offer to hide it', (_, selected) => {
  expect(offeredHiding(selected, { ...nobody, mayHide: true })).toBe('hide_from_others');
});

it.each([
  ['nothing', []],
  ['several objects', [frame, note]],
  ['a sheet of a round', [sheet]],
])('with %s selected should offer nothing', (_, selected) => {
  expect(offeredHiding(selected, { ...nobody, mayHide: true })).toBeNull();
});

it('with no right to moderate should offer nothing', () => {
  expect(offeredHiding([frame], nobody)).toBeNull();
});

it('WRK-13 AK5: with contents the person may see should offer to show them', () => {
  expect(offeredHiding([veiled], { mayHide: false, own: new Set(['frame']) })).toBe(
    'show_to_others',
  );
});

it('WRK-13 AK2: with contents of somebody else should offer nothing', () => {
  expect(offeredHiding([veiled], { ...nobody, mayHide: true })).toBeNull();
});
