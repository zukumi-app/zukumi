import { expect, it } from 'vitest';
import { Pauses } from './pauses.ts';

const start = new Date('2026-12-27T12:00:00Z');
const after = (milliseconds: number): Date => new Date(start.getTime() + milliseconds);

it('with a pause started should know it until it is over', () => {
  const pauses = new Pauses();

  pauses.start('garden', start, 1_000);

  expect(pauses.has('garden', after(999))).toBe(true);
  expect(pauses.has('garden', after(1_000))).toBe(false);
  expect(pauses.has('tools', start)).toBe(false);
});

it('with many boards whose pauses are over should keep none of them', () => {
  const pauses = new Pauses();
  for (const board of ['garden', 'tools', 'kitchen']) pauses.start(board, start, 1_000);

  pauses.start('attic', after(1_000), 1_000);

  expect(pauses.size).toBe(1);
});
