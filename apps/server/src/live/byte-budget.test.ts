import { expect, it } from 'vitest';
import { ByteBudget } from './byte-budget.ts';

const mebibyte = 1024 * 1024;

it('B8: with four mebibytes at once should let them through without a pause', () => {
  const budget = new ByteBudget(() => 0);

  const pauses = Array.from({ length: 4 }, () => budget.spend(mebibyte));

  expect(pauses).toEqual([0, 0, 0, 0]);
});

it('B8: with more than that should take it and pause until it has been regained', () => {
  const budget = new ByteBudget(() => 0);
  budget.spend(4 * mebibyte);

  const pauses = [budget.spend(mebibyte), budget.spend(mebibyte)];

  expect(pauses).toEqual([500, 1_000]);
});

it('B8: with the pause over should regain two mebibytes for each second', () => {
  let time = 0;
  const budget = new ByteBudget(() => time);
  budget.spend(5 * mebibyte);
  time = 1_500;

  const pauses = [budget.spend(2 * mebibyte), budget.spend(mebibyte)];

  expect(pauses).toEqual([0, 500]);
});

it('B8: with a long silence should not save up more than the burst', () => {
  let time = 0;
  const budget = new ByteBudget(() => time);
  time = 3_600_000;

  const pause = budget.spend(5 * mebibyte);

  expect(pause).toBe(500);
});
