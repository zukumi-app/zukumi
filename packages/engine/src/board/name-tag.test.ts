import { expect, it } from 'vitest';
import { listedNames, NameTag } from './name-tag.ts';
import { createTestSign } from './test-support.ts';

const room = { width: 800, height: 600 };

function setUp(parts: readonly string[] = ['Mira Sandhoff']) {
  const { sign, seen } = createTestSign();
  const tag = new NameTag(sign);
  const show = (x: number, y = 200, isBelow = false) => {
    tag.show({ parts, at: { x, y }, radius: 10, isBelow }, 'light', room);
  };
  return { tag, show, shown: seen.children };
}

it('NOT-08 AK4: with somebody to be named should show the whole name above their circle', () => {
  const { show, shown } = setUp();

  show(400);

  // It is 60 wide and 20 high here.
  expect(shown).toMatchObject([
    {
      children: [{ textContent: 'Mira Sandhoff' }],
      style: { transform: 'translate(370.0px, 164.0px)' },
    },
  ]);
});

it('NOT-08 AK4: with a circle at the edge should keep the whole name on the board', () => {
  const { show, shown } = setUp();

  show(795);

  expect(shown[0]?.style.transform).toContain('translate(740.0px');
});

it.each([
  { y: 200, place: 'below it', top: '216.0px' },
  { y: 580, place: 'above it without room below', top: '544.0px' },
])('NOT-08 AK4: with a name that stays should show it $place', ({ y, top }) => {
  const { show, shown } = setUp();

  show(400, y, true);

  expect(shown[0]?.style.transform).toBe(`translate(370.0px, ${top})`);
});

it('NOT-08 AK4: with the names of many people should take several lines instead of a wide one', () => {
  const { show, shown } = setUp();

  show(400);

  const style = shown[0]?.style.cssText ?? '';
  expect(style).toContain('max-width:240px');
  expect(style).not.toContain('nowrap');
});

it('NOT-08 AK4: with several names should only break the line behind a comma', () => {
  const { show, shown } = setUp(listedNames(['Mira Sandhoff', 'Ada Ahorn', 'Bela Birkner'], 'de'));

  show(400);

  const parts = shown[0]?.children ?? [];
  expect(parts.map(({ textContent }) => textContent)).toEqual([
    'Mira Sandhoff,',
    'Ada Ahorn und Bela Birkner',
  ]);
  for (const { style } of parts) expect(style.cssText).toContain('display:inline-block');
});

it.each([
  ['en', ['Mira, ', 'Ada, ', 'and Bela']],
  ['de', ['Mira, ', 'Ada und Bela']],
  ['ja', ['Mira、', 'Ada、', 'Bela']],
] as const)(
  'NOT-08 AK4: with names in %s should list them as the language does',
  (language, parts) => {
    expect(listedNames(['Mira', 'Ada', 'Bela'], language)).toEqual(parts);
  },
);

it('NOT-08 AK4: with nobody to be named any more should hide the name', () => {
  const { tag, show, shown } = setUp();
  show(400);

  tag.show(null, 'light', room);

  expect(shown[0]?.style.display).toBe('none');
});

it('WRK-04 AK13: with nobody to be named at all should add nothing to the board', () => {
  const { tag, shown } = setUp();

  tag.show(null, 'light', room);

  expect(shown).toEqual([]);
});
