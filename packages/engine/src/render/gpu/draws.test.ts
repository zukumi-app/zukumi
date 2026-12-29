import { describe, expect, it } from 'vitest';
import { drawsOf } from './draws.ts';

const plain = { look: 'plain', count: 2 } as const;
const marker = { look: 'marker', count: 3 } as const;
const photo = { look: { picture: 'ladder' }, count: 1 } as const;

const shortOf = (draws: ReturnType<typeof drawsOf>) =>
  draws.map(({ way, first, count }) => [way, first, count]);

describe('order of drawing', () => {
  it('with a picture between others should draw one after the other', () => {
    expect(drawsOf([plain, photo, plain], false)).toEqual([
      { way: 'board', first: 0, count: 2, picture: null },
      { way: 'board', first: 2, count: 1, picture: 'ladder' },
      { way: 'board', first: 3, count: 2, picture: null },
    ]);
  });

  it('with a marker where all ground is bright should only darken', () => {
    expect(shortOf(drawsOf([plain, marker], false))).toEqual([
      ['board', 0, 2],
      ['darken', 2, 3],
    ]);
  });

  it('OBJ-06 AK3: with two markers on dark ground should tell each what lies below it', () => {
    expect(shortOf(drawsOf([plain, marker, plain, marker, plain], true))).toEqual([
      ['board', 0, 2],
      ['ground', 0, 2],
      ['darken', 2, 3],
      ['shine', 2, 3],
      ['board', 5, 2],
      ['ground', 5, 2],
      ['darken', 7, 3],
      ['shine', 7, 3],
      ['board', 10, 2],
      ['ground', 10, 2],
    ]);
  });

  it('with empty runs should leave them out', () => {
    expect(
      drawsOf(
        [
          { ...plain, count: 0 },
          { ...marker, count: 0 },
        ],
        true,
      ),
    ).toEqual([]);
  });
});
