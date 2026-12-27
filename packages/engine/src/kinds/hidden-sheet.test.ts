import { paperColors, type PathCommand } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { boundsOf, encloses, grow } from '../geometry.ts';
import { pathMesh } from '../render/path-mesh.ts';
import { nothingLaidOut, testObject } from '../test-support.ts';
import type { DrawItem } from './draw-item.ts';
import { viewOf } from './index.ts';

function draw(kind: 'hidden_sheet' | 'note', props: object = {}): DrawItem[] {
  const object = testObject('a', kind, props);
  const context = { text: () => null, expanded: false, way: [], sizeOf: nothingLaidOut, height: 0 };
  return viewOf(object).draw(object, context);
}

const pathsOf = (items: readonly DrawItem[]): (readonly PathCommand[])[] =>
  items.flatMap((item) => (item.type === 'path' ? [item.path] : []));

/** What lies on the paper of a hidden sheet: the pale lines all over it, and the sign. */
function marksOn(props: object = {}) {
  const items = draw('hidden_sheet', props).filter((item) => item.type === 'path');
  const [hatch, sign, ...others] = items;
  if (hatch === undefined || sign === undefined) throw new Error('Something is missing');
  return { hatch, sign, others };
}

describe('a hidden sheet', () => {
  it.each(paperColors)('WRK-04 AK4: with %s paper should show its darker back', (color) => {
    expect(draw('hidden_sheet', { color })[0]).toMatchObject({
      type: 'paper',
      color: `note-back-${color}`,
    });
  });

  it('WRK-04 AK4: with nothing written should never look like an empty note', () => {
    expect(pathsOf(draw('note'))).toHaveLength(0);
    expect(pathsOf(draw('hidden_sheet'))).toHaveLength(2);
  });

  it('WRK-04 AK4: with its hatching should cover the paper with pale lines', () => {
    const { hatch } = marksOn();

    const covered = boundsOf(hatch.path);
    expect(hatch).toMatchObject({ fill: null, stroke: { color: 'note-meta' } });
    expect(hatch.opacity).toBeLessThan(0.5);
    // All but the margins of a sheet with 200 units.
    expect(Math.min(covered?.width ?? 0, covered?.height ?? 0)).toBeGreaterThan(150);
  });

  it.each([0.7, 1, 1.4])(
    'WRK-04 AK4: with the scale %d should carry its sign in the middle',
    (scale) => {
      const { sign, others } = marksOn({ scale });

      const place = boundsOf(sign.path);
      expect(sign).toMatchObject({ fill: null, stroke: { color: 'note-meta' } });
      expect(sign.opacity).toBeUndefined();
      expect((place?.x ?? 0) + (place?.width ?? 0) / 2).toBeCloseTo((200 * scale) / 2);
      expect(others).toEqual([]);
    },
  );

  it('WRK-04 AK4: with a folded corner on its sign should end no line in a spike', () => {
    const { sign } = marksOn();

    const pieces = pathMesh(sign.path, { isFilled: false, stroke: sign.stroke, tolerance: 0.1 });

    // How far the edge of a line reaches at its ends, in halves of its width.
    const reaches = pieces.flatMap(({ numbers: [, , , , aX, aY, bX, bY] }) => [
      Math.hypot(aX, aY),
      Math.hypot(bX, bY),
    ]);
    expect(Math.max(...reaches)).toBeLessThan(1.5);
  });

  it.each([
    ['normal', 0.7],
    ['normal', 1.4],
    ['wide', 0.7],
    ['wide', 1.4],
  ])('WRK-04 AK4: with the format %s at %d should keep its marks on the sheet', (format, scale) => {
    const items = draw('hidden_sheet', { format, scale });
    const [paper] = items;
    if (paper?.type !== 'paper') throw new Error('There is no paper');
    const sheet = { x: 0, y: 0, width: paper.width, height: paper.height };

    const marks = pathsOf(items).flatMap((path) => boundsOf(path) ?? []);

    // A bent sheet ends a twentieth higher at its corners.
    const inner = grow(sheet, -paper.height / 20);
    expect(marks.filter((rect) => !encloses(inner, rect))).toEqual([]);
  });

  it('WRK-04 AK2: with everything it draws should show no text', () => {
    expect(draw('hidden_sheet').some(({ type }) => type === 'text')).toBe(false);
  });
});
