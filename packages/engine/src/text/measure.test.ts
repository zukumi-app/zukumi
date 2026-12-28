import { describe, expect, it } from 'vitest';
import { loadBoardFont } from './measure.ts';

/** Only loading is used. */
function documentWith(count: number): Parameters<typeof loadBoardFont>[0] {
  const load = () => Promise.resolve(Array.from({ length: count }, () => ({})));
  return { readyState: 'complete', defaultView: null, fonts: { load } };
}

describe('board font', () => {
  it('with both files declared should resolve', async () => {
    await expect(loadBoardFont(documentWith(2))).resolves.toBeUndefined();
  });

  it('with the style sheet missing should fail instead of measuring another font', async () => {
    await expect(loadBoardFont(documentWith(0))).rejects.toThrow('The board font is not declared.');
  });
});
