import { zoomLimits } from '@zukumi/model/service';
import { describe, expect, it } from 'vitest';
import {
  coveredInsets,
  fitted,
  rectToScreen,
  revealed,
  toBoard,
  toScreen,
  type View,
  zoomed,
} from './view.ts';

const size = { width: 1000, height: 600 };
const nothingCovered = { left: 0, top: 0, right: 0, bottom: 0 };
const fit = { margin: 90, maxZoom: 1 };

function viewOf(changes: Partial<View> = {}): View {
  return { center: { x: 0, y: 0 }, zoom: 1, ...changes };
}

describe('view', () => {
  it('ZFL-01 AK1: with zooming should keep the point under the pointer in place', () => {
    const view = viewOf({ center: { x: 4711.5, y: -300 }, zoom: 0.7 });
    const pointer = { x: 812, y: 77 };
    const before = toBoard(view, size, pointer);

    const after = toScreen(zoomed(view, size, 3.3, pointer), size, before);

    expect(after.x).toBeCloseTo(pointer.x, 6);
    expect(after.y).toBeCloseTo(pointer.y, 6);
  });

  it.each([
    { factor: 1e6, zoom: zoomLimits.max },
    { factor: 1e-6, zoom: zoomLimits.min },
  ])('with a factor of $factor should stop at a zoom of $zoom', ({ factor, zoom }) => {
    const view = zoomed(viewOf(), size, factor, { x: 10, y: 10 });

    expect(view.zoom).toBe(zoom);
  });

  it('ZFL-02 AK1: with a covered bottom should fit everything above it', () => {
    const covered = coveredInsets(size, [{ x: 300, y: 500, width: 400, height: 100 }]);
    const content = { x: 0, y: 0, width: 4000, height: 3000 };

    const view = fitted(content, size, covered, fit);

    const shown = rectToScreen(view, size, content);
    expect(shown.y).toBeGreaterThanOrEqual(0);
    expect(shown.y + shown.height).toBeLessThanOrEqual(500 + 1e-6);
  });

  it('ZFL-02 AK1: with a panel on the right should fit everything beside it', () => {
    const covered = coveredInsets(size, [{ x: 652, y: 60, width: 348, height: 530 }]);
    const content = { x: -50, y: -50, width: 5000, height: 300 };

    const view = fitted(content, size, covered, fit);

    const shown = rectToScreen(view, size, content);
    expect(shown.x).toBeGreaterThanOrEqual(0);
    expect(shown.x + shown.width).toBeLessThanOrEqual(652 + 1e-6);
  });

  it('with little content should not enlarge it', () => {
    const view = fitted({ x: 0, y: 0, width: 20, height: 20 }, size, nothingCovered, fit);

    expect(view).toEqual({ center: { x: 10, y: 10 }, zoom: 1 });
  });

  it('with a visible object should not move to reveal it', () => {
    const view = viewOf();

    const next = revealed(view, size, nothingCovered, { x: 0, y: 0, width: 200, height: 200 });

    expect(next).toBe(view);
  });

  it('with an object below the edge should move just as far as needed', () => {
    const rect = { x: 0, y: 250, width: 200, height: 200 };

    const next = revealed(viewOf(), size, nothingCovered, rect);

    const shown = rectToScreen(next, size, rect);
    expect(next.center.x).toBe(0);
    expect(shown.y + shown.height).toBeCloseTo(600 - 48, 6);
  });
});
