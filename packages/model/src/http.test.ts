import { expect, it } from 'vitest';
import { boardViewSchema } from './http.ts';
import {
  boardCreateSchema,
  boardPatchSchema,
  boardPreviewSchema,
  boardVisitSchema,
  demoSignInSchema,
} from './board-requests.ts';
import { accessChangeSchema } from './workspace-management.ts';
import { previewObjects } from './preview.ts';
import { boardState, noteObject, testId } from './test-support/factories.ts';

it('with spaces around the name should remove them', () => {
  expect(boardCreateSchema.parse({ name: '  Plan ', language: 'de' }).name).toBe('Plan');
});

it.each([
  ['an empty name', { name: '  ', language: 'de' }],
  ['a name that is too long', { name: 'x'.repeat(121), language: 'de' }],
  ['a null character', { name: 'a\0b', language: 'de' }],
  ['half a surrogate pair', { name: 'a\ud800b', language: 'de' }],
  ['an unknown language', { name: 'Plan', language: 'xx' }],
  ['an unknown key', { name: 'Plan', language: 'de', owner: testId(1) }],
])('with %s should refuse to create a board', (_, body) => {
  expect(boardCreateSchema.safeParse(body).success).toBe(false);
});

it('with only one property should accept the change of a board', () => {
  expect(boardPatchSchema.parse({ language: 'en' })).toEqual({ language: 'en' });
});

it.each([
  ['view', true],
  ['full', true],
  // A ban.
  ['none', true],
])('with the right %s for another person should answer %s', (right, expected) => {
  expect(accessChangeSchema.safeParse({ right }).success).toBe(expected);
});

it.each([
  [1, true],
  [0, false],
])('with a view at the zoom %d should answer %s', (zoom, expected) => {
  const body = { view: { center: { x: 0, y: 0 }, zoom } };

  expect(boardVisitSchema.safeParse(body).success).toBe(expected);
});

it.each([
  [5e-324, 1e300, { center: { x: 10_000_000, y: 0 }, zoom: 0.02 }],
  [1e300, -1e300, { center: { x: -10_000_000, y: 0 }, zoom: 32 }],
  [2, 5.5, { center: { x: 5.5, y: 0 }, zoom: 2 }],
])(
  'ZFL-02: with a view at the zoom %d and the place %d should lead to the closest there is',
  (zoom, x, expected) => {
    expect(boardViewSchema.parse({ center: { x, y: 0 }, zoom })).toEqual(expected);
  },
);

it.each([
  ['whole pixels', { width: 390, height: 788 }, true],
  ['parts of a pixel', { width: 390.5, height: 788 }, false],
  ['no height', { width: 390, height: 0 }, false],
  ['more than any screen has', { width: 390, height: 1_000_000 }, false],
  ['something else beside it', { width: 390, height: 788, device: 'phone' }, false],
])('ZFL-02 AK4: with a canvas of %s should say whether to remember it', (_case, size, expected) => {
  const body = { view: { center: { x: 0, y: 0 }, zoom: 1, size } };

  expect(boardVisitSchema.safeParse(body).success).toBe(expected);
});

it('with a demo person and no target should accept the sign-in', () => {
  expect(demoSignInSchema.parse({ person: 'a' })).toEqual({ person: 'a' });
});

it('with the objects of a preview should accept the answer', () => {
  const objects = previewObjects(boardState([noteObject(testId(1))]), 200);

  expect(boardPreviewSchema.parse({ objects })).toEqual({ objects });
});
