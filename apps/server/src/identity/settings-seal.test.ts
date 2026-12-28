import { randomBytes, randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { preferencesPatchSchema, type StoredPreferences } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { SettingsSeal, type StoredRow } from './settings-seal.ts';

const person = randomUUID();
const chosen: StoredPreferences = { colorScheme: 'dark', largerText: true, motion: 'reduced' };
const seal = new SettingsSeal(randomBytes(32));
const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

/** As the row comes back from the database. */
function stored(
  preferences: StoredPreferences,
  by = seal,
): StoredRow & { readonly sealed: Buffer } {
  const { data, sealed } = by.split(person, preferences);
  return { data: preferencesPatchSchema.parse(JSON.parse(data)), sealed };
}

beforeEach(() => {
  warn.mockClear();
});

it('BAR-09 AK3: with choices for accessibility should seal exactly these and give them back', () => {
  const row = stored(chosen);

  expect(row.data).toEqual({ colorScheme: 'dark' });
  expect(row.sealed.toString('latin1')).not.toMatch(/larger|motion|reduced/);
  expect(seal.join(person, row)).toEqual(chosen);
});

it('BAR-09 AK3: with and without choices should look alike in the database', () => {
  const [none, some] = [stored({}), stored(chosen)];

  expect(none.sealed).toHaveLength(some.sealed.length);
  expect(stored(chosen).sealed.equals(some.sealed)).toBe(false);
});

it('BAR-09 AK3: with the row of somebody else should not reveal the choices', () => {
  expect(seal.join(randomUUID(), stored(chosen))).toEqual({ colorScheme: 'dark' });
});

it.each([
  ['another key', stored(chosen, new SettingsSeal(randomBytes(32))).sealed],
  ['something cut off', stored(chosen).sealed.subarray(0, 20)],
  ['nothing', Buffer.alloc(0)],
])('with %s in the database should keep everything else and say so in the log', (_case, sealed) => {
  expect(seal.join(person, { data: { colorScheme: 'dark' }, sealed })).toEqual({
    colorScheme: 'dark',
  });
  expect(warn).toHaveBeenCalledOnce();
  expect(JSON.stringify(warn.mock.calls)).not.toContain(person);
});

it('with a row from before anything was sealed should read it as it is', () => {
  expect(seal.join(person, { data: chosen, sealed: null })).toEqual(chosen);
});

it('ZUS-06 AK1: with a newer choice written by an older server should take that one', () => {
  const { sealed } = stored(chosen);

  expect(seal.join(person, { data: { motion: 'full' }, sealed })).toEqual({
    largerText: true,
    motion: 'full',
  });
});

it('BAR-09 AK3: with another key and something else changed should leave the sealed choices for the right one', () => {
  const { sealed } = stored(chosen);
  const stranger = new SettingsSeal(randomBytes(32));

  const row = stranger.change(person, { data: { motion: 'full' }, sealed }, { wheel: 'zoom' });

  expect(row.sealed).toBe(sealed);
  expect(JSON.parse(row.data)).toEqual({ motion: 'full', wheel: 'zoom' });
});

it('BAR-09 AK3: with another key and a new choice for accessibility should seal that one', () => {
  const stranger = new SettingsSeal(randomBytes(32));
  const row = { data: {}, sealed: stored(chosen).sealed };

  const { sealed } = stranger.change(person, row, { strongerContrast: true });

  expect(stranger.join(person, { data: {}, sealed })).toEqual({ strongerContrast: true });
});
