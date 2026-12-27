import type { BoardDetails, BoardView } from '@zukumi/model';
import { expect, it } from 'vitest';
import { isSimilarCanvas, linkedObject, lyingIn, objectLink, openingOf } from './opening';

const visited: BoardView = { center: { x: 1, y: 1 }, zoom: 1 };
const start: BoardView = { center: { x: 9, y: 9 }, zoom: 2 };

function board(views: Pick<BoardDetails, 'view' | 'startView'>): BoardDetails {
  return views as BoardDetails;
}

it('ZFL-02 AK4: with an earlier visit should open where the person was', () => {
  expect(openingOf(board({ view: visited, startView: start }))).toEqual(visited);
});

it('ZFL-02 AK4: with the first visit should open at the start view', () => {
  expect(openingOf(board({ view: null, startView: start }))).toEqual(start);
});

it('ZFL-02 AK4: with neither should leave it to the whole content', () => {
  expect(openingOf(board({ view: null, startView: null }))).toBeNull();
});

it('ZFL-02 AK5: with the link of an object should find the object again', () => {
  const link = new URL(objectLink('https://board.test', 'some-board', 'some-note'));

  expect(link.pathname).toBe('/boards/some-board');
  expect(linkedObject(link.hash)).toBe('some-note');
});

it.each(['', '#', '#section'])('with the address part "%s" should point at no object', (hash) => {
  expect(linkedObject(hash)).toBeNull();
});

const laptop = { width: 1280, height: 744 };

it.each([
  ['a phone', { width: 390, height: 788 }, false],
  ['half a window', { width: 640, height: 744 }, false],
  ['a slightly larger screen', { width: 1512, height: 862 }, true],
])(
  'ZFL-02 AK4: with %s after a laptop should tell whether a view fits as it is',
  (_case, other, expected) => {
    expect(isSimilarCanvas(laptop, other)).toBe(expected);
    expect(isSimilarCanvas(other, laptop)).toBe(expected);
  },
);

it('ZFL-02 AK4: with an area should find what lies in it as a whole', () => {
  const area = { x: 0, y: 0, width: 100, height: 100 };
  const bounds = new Map([
    ['inside', { x: 0, y: 0, width: 100, height: 50 }],
    ['partly', { x: 50, y: 50, width: 100, height: 10 }],
    ['outside', { x: 500, y: 0, width: 10, height: 10 }],
  ]);

  const found = lyingIn(area, [...bounds.keys(), 'unknown'], (id) => bounds.get(id) ?? null);

  expect(found).toEqual(['inside']);
});
