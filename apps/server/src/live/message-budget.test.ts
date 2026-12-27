import { expect, it } from 'vitest';
import { MessageBudget } from './message-budget.ts';

function spend(budget: MessageBudget, times: number): boolean[] {
  return Array.from({ length: times }, () => budget.spend());
}

it('with 200 messages at once should let them through and refuse the next', () => {
  const budget = new MessageBudget(() => 0);

  const answers = spend(budget, 201);

  expect(answers.filter(Boolean)).toHaveLength(200);
  expect(answers.at(-1)).toBe(false);
});

it('with a pause should allow 60 more for each second', () => {
  let time = 0;
  const budget = new MessageBudget(() => time);
  spend(budget, 200);
  time = 1000;

  const answers = spend(budget, 61);

  expect(answers.filter(Boolean)).toHaveLength(60);
});

it('with a long pause should not save up more than the burst', () => {
  let time = 0;
  const budget = new MessageBudget(() => time);
  time = 3_600_000;

  const answers = spend(budget, 300);

  expect(answers.filter(Boolean)).toHaveLength(200);
});
