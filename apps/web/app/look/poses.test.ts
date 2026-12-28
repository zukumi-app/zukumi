import { expect, it } from 'vitest';
import type { Pose } from './mascot';

const files = import.meta.glob<string>('./poses/*.vue', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const poses: readonly Pose[] = [
  'day',
  'empty',
  'evening',
  'help',
  'morning',
  'night',
  'offline',
  'search',
  'trash',
];

it('with every pose should have exactly one drawing', () => {
  const names = Object.keys(files).map((path) =>
    path.replace(/^.*\/Pose(\w+)\.vue$/, '$1').toLowerCase(),
  );

  expect(names.toSorted()).toEqual(poses);
});

it.each(Object.entries(files))(
  'with the drawing %s should bring no frame of its own, use tokens only and stay still',
  (_, drawing) => {
    expect(drawing).not.toMatch(/<svg|<script|<style|<animate/);
    expect(drawing).not.toMatch(/#[\da-f]{3,8}\b|rgb|\s(fill|stroke|style)=/i);
    expect(drawing).toMatch(/class="[^"]*fill-line-petrol/);
  },
);
