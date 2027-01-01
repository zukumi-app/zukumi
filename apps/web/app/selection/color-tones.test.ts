import { tokens } from '@zukumi/design';
import { expect, it } from 'vitest';
import { toneOf } from './color-tones';

const { note, line, marker } = tokens.colors;

const channelsOf = (color: string | null): number[] =>
  [1, 3, 5].map((at) => Number.parseInt((color ?? '').slice(at, at + 2), 16));

it.each([
  ['paper', 'note-mint', note.light.mint],
  ['a line', 'line-blue', line.light.blue],
  ['letters on paper', 'note-text-blue', line.light.blue],
  ['a marker', 'marker-green', marker.green],
])('with %s should give a lighter and a darker tone of it', (_case, token, color) => {
  const [lighter, own, darker] = [toneOf(token, 'lighter'), color, toneOf(token, 'darker')].map(
    channelsOf,
  );

  for (const channel of [0, 1, 2]) {
    expect(lighter?.[channel]).toBeGreaterThan(own?.[channel] ?? Infinity);
    expect(darker?.[channel]).toBeLessThan(own?.[channel] ?? 0);
  }
});

it('with white should give only a darker tone, as nothing is lighter', () => {
  expect(toneOf('note-white', 'lighter')).toBeNull();
  expect(toneOf('note-white', 'darker')).not.toBeNull();
});

it.each([
  ['no colour', null],
  ['something that is no colour', 'note-nowhere'],
])('with %s should give no tone', (_case, token) => {
  expect([toneOf(token, 'lighter'), toneOf(token, 'darker')]).toEqual([null, null]);
});
