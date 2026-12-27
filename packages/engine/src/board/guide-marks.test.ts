import { describe, expect, it } from 'vitest';
import { guideMarks } from './marks.ts';

const rectsOf = (marks: ReturnType<typeof guideMarks>) =>
  marks.map((mark) => (mark.type === 'frame' ? mark.rect : null));

describe('guides', () => {
  it.each([
    { axis: 'x', rect: { x: 300, y: -50, width: 0, height: 250 } },
    { axis: 'y', rect: { x: -50, y: 300, width: 250, height: 0 } },
  ] as const)(
    'ZFL-07 AK3: with equal places on $axis should draw one line across',
    ({ axis, rect }) => {
      const marks = guideMarks([{ type: 'line', axis, at: 300, from: -50, to: 200 }], 1);

      expect(rectsOf(marks)).toEqual([rect]);
    },
  );

  it('ZFL-07 AK3: with an equal distance should draw it with a stop at both ends', () => {
    const marks = guideMarks([{ type: 'gap', axis: 'x', at: 100, from: 200, to: 260 }], 2);

    // The stops are 4 pixels long to both sides, which is 2 units at this zoom.
    expect(rectsOf(marks)).toEqual([
      { x: 200, y: 100, width: 60, height: 0 },
      { x: 200, y: 98, width: 0, height: 4 },
      { x: 260, y: 98, width: 0, height: 4 },
    ]);
  });
});
