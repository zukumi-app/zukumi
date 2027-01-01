import { expect, it } from 'vitest';
import { continues, hadVersion, withWriter } from './note-origin.ts';
import { testId } from './test-support/factories.ts';

const [mine, theirs, earlier] = [testId(1), testId(2), testId(3)];

it.each([
  ['the confirmed version', { version: 4, writers: [] }, true],
  [
    'an own version without an answer',
    { version: 6, writers: [{ writer: mine, version: 6 }] },
    true,
  ],
  [
    'the version of an earlier page',
    { version: 5, writers: [{ writer: earlier, version: 5 }] },
    true,
  ],
  [
    'what the earlier page has written after it was left',
    { version: 6, writers: [{ writer: earlier, version: 6 }] },
    false,
  ],
  [
    'another text on top of the own one',
    {
      version: 6,
      writers: [
        { writer: mine, version: 5 },
        { writer: theirs, version: 6 },
      ],
    },
    false,
  ],
  [
    'a text of an older browser on top of the own one',
    { version: 6, writers: [{ writer: mine, version: 5 }] },
    false,
  ],
])(
  'WRK-04 AK7: with %s saved should know whether the next version continues it',
  (...[, saved, isContinued]) => {
    const origin = { writer: mine, base: 4, after: { writer: earlier, version: 5 } };

    expect(continues(saved, origin)).toBe(isContinued);
  },
);

it('WRK-04 AK7: with a version replaced by another tab should still know it was saved', () => {
  const saved = {
    version: 6,
    writers: [
      { writer: mine, version: 5 },
      { writer: theirs, version: 6 },
    ],
  };
  const origin = { writer: mine, base: 4 };

  expect([5, 7].map((version) => hadVersion(saved, origin, version))).toEqual([true, false]);
});

it('WRK-04 AK7: with a backup restored should not take a confirmed number for a saved version', () => {
  const saved = { version: 3, writers: [{ writer: mine, version: 3 }] };

  expect(hadVersion(saved, { writer: mine, base: 9 }, 9)).toBe(false);
});

it('WRK-05 AK2: with a page that continues an earlier one should keep only the new writer', () => {
  const writers = withWriter(
    [{ writer: earlier, version: 5 }],
    { writer: mine, base: 4, after: { writer: earlier, version: 5 } },
    6,
  );

  expect(writers).toEqual([{ writer: mine, version: 6 }]);
});

it('WRK-05 AK2: with very many tabs should forget the first ones', () => {
  const many = Array.from({ length: 20 }, (_, index) => ({
    writer: testId(index),
    version: index,
  }));

  const writers = withWriter(many, { writer: testId(99), base: 0 }, 21);

  expect(writers).toHaveLength(20);
  expect(writers.at(-1)).toEqual({ writer: testId(99), version: 21 });
  expect(writers).not.toContainEqual(many[0]);
});
