import { describe, expect, it } from 'vitest';
import { createPalette } from '../render/palette.ts';
import type { Guide } from '../snapping/snap.ts';
import { GuideLabels } from './guide-labels.ts';
import { createTestElement } from './test-support.ts';

const palette = createPalette('light');
const twice = ({ x, y }: { x: number; y: number }) => ({ x: x * 2, y: y * 2 });
const gap = (axis: Guide['axis']): Guide => ({ type: 'gap', axis, at: 10, from: 100, to: 140.4 });
const line: Guide = { type: 'line', axis: 'x', at: 0, from: 0, to: 50 };

describe('labels of equal distances', () => {
  it('ZFL-07 AK3: with a distance should name its length beside its middle', () => {
    const { element, seen } = createTestElement();

    new GuideLabels(element).show([gap('x'), gap('y'), line], palette, twice);

    expect(seen.children.map(({ textContent, style }) => [textContent, style.transform])).toEqual([
      ['40', 'translate(240.4px, 20.0px) translate(-50%, 6px)'],
      ['40', 'translate(20.0px, 240.4px) translate(8px, -50%)'],
    ]);
  });

  it('ZFL-07 AK3: with nothing lined up any more should take the labels away', () => {
    const { element, seen } = createTestElement();
    const labels = new GuideLabels(element);
    labels.show([gap('x')], palette, twice);

    labels.show([], palette, twice);

    expect(seen.children).toEqual([]);
  });
});
