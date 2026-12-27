import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { countUnits } from './count-units';
import { offeredArranging } from './offered';

const single = boardObject('shape');
const other = boardObject('note');
const third = boardObject('text');
const grouped = [
  boardObject('shape', { groups: ['g'] }),
  boardObject('shape', { groups: ['g', 'inner'] }),
];

it('ZFL-08 AK1: with a group among the objects should count it as one', () => {
  expect(countUnits([...grouped, single])).toBe(2);
  expect(countUnits([single, boardObject('connector')])).toBe(1);
});

it('ZFL-08 AK1: with one object should offer layers but nothing that takes two', () => {
  const offered = offeredArranging([single]);

  expect(offered).toEqual(expect.arrayContaining(['to_front', 'to_top', 'lock']));
  expect(offered).not.toContain('align_left');
  expect(offered).not.toContain('group');
});

it('ZFL-08 AK1: with two objects should offer to align, with three also to distribute', () => {
  expect(offeredArranging([single, other])).toContain('align_left');
  expect(offeredArranging([single, other])).not.toContain('distribute_x');
  expect(offeredArranging([single, other, third])).toContain('distribute_x');
});

it('ZFL-08 AK2: with a group selected should offer to dissolve it and not to group it again', () => {
  const offered = offeredArranging(grouped);

  expect(offered).toContain('ungroup');
  expect(offered).not.toContain('group');
});

it('with nothing selected should offer nothing', () => {
  expect(offeredArranging([])).toEqual([]);
});

it('NOT-10 AK1: with nothing but notes should offer to stack them', () => {
  expect(offeredArranging([other, boardObject('note')])).toContain('stack');
  expect(offeredArranging([other, single])).not.toContain('stack');
  expect(offeredArranging([other])).not.toContain('stack');
});
