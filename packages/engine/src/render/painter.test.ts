import { describe, expect, it, vi } from 'vitest';
import type { DrawGroup, DrawItem } from '../kinds/draw-item.ts';
import { ellipsePath, rectanglePath } from '../kinds/paths.ts';
import { createSheet, testMeasure } from '../test-support.ts';
import { fixedSize, layoutText, plainParagraph } from '../text/index.ts';
import { form, INSTANCE_BYTES, type Run } from './instances.ts';
import { type Layer, Painter, type Picture } from './painter.ts';
import { createPalette } from './palette.ts';
import { Pictures } from './pictures.ts';
import type { Paper, Pass, Surface } from './surface.ts';
import { TextAtlas } from './text-atlas.ts';
import { range } from '../range.ts';

/** Remembers what would go to the graphics card. */
class TestSurface implements Surface {
  readonly rectangles = new Map<string, Float32Array>();
  readonly runs = new Map<string, readonly Run[]>();
  readonly pictures: (readonly Pass[])[] = [];
  readonly papers: Paper[] = [];
  handovers = 0;
  arrivals = 0;
  sheets = 0;

  resize(): void {
    // Nothing to resize.
  }

  setRectangles(key: string, data: Uint32Array<ArrayBuffer>, runs: readonly Run[]): void {
    this.runs.set(
      key,
      runs.filter(({ count }) => count > 0).map((run) => ({ ...run })),
    );
    this.handovers += 1;
    this.rectangles.set(key, new Float32Array(data.slice().buffer));
  }

  putPicture(): void {
    this.arrivals += 1;
  }

  dropPicture(): void {
    // Nothing to free.
  }

  dropRectangles(key: string): void {
    this.rectangles.delete(key);
  }

  putText(): void {
    this.sheets += 1;
  }

  draw(...[, , passes, paper]: Parameters<Surface['draw']>): void {
    this.pictures.push(passes);
    this.papers.push(paper);
  }

  destroy(): void {
    // Nothing to free.
  }

  /** The forms of the rectangles under a key, from bottom to top. */
  formsOf(key: string): number[] {
    const numbers = this.rectangles.get(key) ?? new Float32Array();
    const size = INSTANCE_BYTES / 4;
    return range(numbers.length / size).map((index) => numbers[index * size + 4] ?? -1);
  }
}

function setUp(): { surface: TestSurface; painter: Painter } {
  const surface = new TestSurface();
  const atlas = new TextAtlas(createSheet(), testMeasure, 2, () => {
    surface.putText();
  });
  const source = { width: 100, height: 100, close: () => undefined };
  const pictures = new Pictures(surface, {
    loadMedia: () => Promise.resolve(source),
    drawEmoji: () => source,
    shrink: () => source,
    onArrival: () => undefined,
  });
  return { surface, painter: new Painter(surface, atlas, pictures) };
}

const palette = createPalette('light');

function textItem(fontSize: number): DrawItem {
  const paragraphs = ['Hallo'];
  const box = { width: 200, height: null, align: 'start' as const, attempts: fixedSize(fontSize) };
  const layout = layoutText(paragraphs.map(plainParagraph), box, testMeasure, () => []);
  return {
    type: 'text',
    text: { paragraphs, layout, boxWidth: 200 },
    color: 'ink',
    x: 0,
    y: 0,
    scale: 1,
  };
}

function groupOf(...items: DrawItem[]): DrawGroup {
  return {
    object: 'a',
    matrix: [1, 0, 0, 1, 50, 50],
    bounds: { x: 50, y: 50, width: 200, height: 200 },
    opacity: 1,
    items,
  };
}

function pictureOf(groups: readonly DrawGroup[], zoom = 1, changes: Partial<Layer> = {}): Picture {
  return {
    view: { scale: zoom, origin: { x: 0, y: 0 }, width: 800, height: 600, pixelRatio: 1 },
    palette,
    layers: [
      {
        key: 'board',
        revision: 1,
        groups,
        marks: [],
        offset: { x: 0, y: 0 },
        lift: 0,
        ...changes,
      },
    ],
    paper: 'flat',
    sharpen: true,
    textBudget: 100,
  };
}

const outline = { x: 0, y: 0, width: 200, height: 100 };
const filled = { type: 'path', fill: 'note-mint', stroke: null } as const;

it('with drawings should hand over their rectangles from bottom to top', () => {
  const { surface, painter } = setUp();
  const paper = {
    type: 'paper',
    width: 200,
    height: 200,
    scale: 1,
    color: 'note-straw',
  } as const;

  painter.paint(
    pictureOf([
      groupOf(paper),
      groupOf(
        { ...filled, path: rectanglePath(outline) },
        { ...filled, path: ellipsePath(outline) },
      ),
    ]),
  );

  expect(surface.formsOf('board')).toEqual([form.paper, form.rectangle, form.ellipse]);
});

it('OBJ-07 AK1: with an image that arrives later should paint the board again', async () => {
  const { surface, painter } = setUp();
  const crop = { x: 0, y: 0, width: 1, height: 1 };
  const image = { type: 'image', media: 'photo', crop, width: 90, height: 60 } as const;
  const picture = pictureOf([groupOf(image)]);
  painter.paint(picture);
  await vi.waitFor(() => {
    expect(surface.arrivals).toBe(1);
  });

  painter.paint(picture);

  expect(surface.pictures).toHaveLength(2);
  expect(surface.handovers).toBe(1);
  expect(surface.runs.get('board')).toEqual([{ look: { picture: 'photo' }, count: 1 }]);
});

it('OBJ-06 AK3: with marks around a marker line should draw them like all other marks', () => {
  const { surface, painter } = setUp();
  const points = Float32Array.from([0, 0, 8, 50, 0, 8]);
  const marker = { type: 'ribbon', points, color: 'marker-yellow', isMarker: true } as const;
  const mark = { type: 'area', rect: outline } as const;

  painter.paint(pictureOf([groupOf(marker)], 1, { key: 'held', marks: [mark] }));

  expect(surface.runs.get('held')).toEqual([
    { look: 'marker', count: 1 },
    { look: 'plain', count: 1 },
  ]);
});

it('OBJ-06 AK3: with notes and markers in turns should draw what does not touch together', () => {
  const { surface, painter } = setUp();
  const points = Float32Array.from([0, 0, 8, 50, 0, 8]);
  const marker = { type: 'ribbon', points, color: 'marker-yellow', isMarker: true } as const;
  const sheet = { ...filled, path: rectanglePath(outline) };
  const at = (item: DrawItem, x: number): DrawGroup => ({
    ...groupOf(item),
    bounds: { x, y: 50, width: 200, height: 100 },
  });
  const apart = [at(sheet, 0), at(marker, 0), at(sheet, 300), at(marker, 300)];
  const covered = [...apart, at(sheet, 100)];

  painter.paint(pictureOf(apart, 1, { key: 'apart' }));
  painter.paint(pictureOf(covered, 1, { key: 'covered' }));

  const looks = (key: string): unknown[] =>
    (surface.runs.get(key) ?? []).map(({ look, count }) => [look, count]);
  expect(looks('apart')).toEqual([
    ['plain', 2],
    ['marker', 2],
  ]);
  expect(looks('covered')).toEqual([
    ['plain', 2],
    ['marker', 2],
    ['plain', 1],
  ]);
});

it('OBJ-06 AK3: with marker lines should keep them apart from everything else', () => {
  const { surface, painter } = setUp();
  const points = Float32Array.from([0, 0, 8, 50, 0, 8, 90, 40, 8]);
  const marker = { type: 'ribbon', points, color: 'marker-yellow', isMarker: true } as const;
  const box = { ...filled, path: rectanglePath(outline) };

  painter.paint(
    pictureOf([groupOf(box), groupOf(box), groupOf(marker), groupOf(marker), groupOf(box)]),
  );

  expect(surface.runs.get('board')).toEqual([
    { look: 'plain', count: 2 },
    { look: 'marker', count: 4 },
    { look: 'plain', count: 1 },
  ]);
});

it('with a readable text should draw its letters, and bars for smaller zooms', () => {
  const { surface, painter } = setUp();

  painter.paint(pictureOf([groupOf(textItem(20))]));

  expect(surface.formsOf('board')).toEqual([form.bar, form.text]);
  expect(surface.sheets).toBe(1);
});

it('ZFL-03 AK1: with text below 6 px should only draw bars', () => {
  const { surface, painter } = setUp();

  painter.paint(pictureOf([groupOf(textItem(20))], 0.29));

  expect(surface.formsOf('board')).toEqual([form.bar]);
  expect(surface.sheets).toBe(0);
});

it('with many texts should hand them over on few sheets', () => {
  const { surface, painter } = setUp();

  painter.paint(pictureOf(Array.from({ length: 40 }, () => groupOf(textItem(20)))));

  expect(surface.sheets).toBe(1);
});

it('with a text outside the view should not draw it', () => {
  const { surface, painter } = setUp();
  const far = { ...groupOf(textItem(20)), bounds: { x: 9000, y: 0, width: 200, height: 200 } };

  painter.paint(pictureOf([far]));

  expect(surface.sheets).toBe(0);
});

it('with the zoom still changing should keep the old picture of a text', () => {
  const { surface, painter } = setUp();
  const groups = [groupOf(textItem(20))];
  painter.paint(pictureOf(groups));

  painter.paint({ ...pictureOf(groups, 1.3), sharpen: false });
  const during = surface.sheets;
  painter.paint(pictureOf(groups, 1.3));

  expect([during, surface.sheets]).toEqual([1, 2]);
});

it('with nothing changed should not draw again', () => {
  const { surface, painter } = setUp();
  const picture = pictureOf([groupOf(textItem(20))]);
  painter.paint(picture);

  painter.paint(picture);

  expect(surface.pictures).toHaveLength(1);
});

it('NOT-14 AK2, AK4: with the paper raised should draw at once, but hand nothing over again', () => {
  const { surface, painter } = setUp();
  const picture = pictureOf([groupOf({ ...outline, ...filled, path: rectanglePath(outline) })]);
  painter.paint(picture);

  painter.paint({ ...picture, paper: 'raised' });

  expect(surface.papers).toEqual(['flat', 'raised']);
  expect(surface.handovers).toBe(1);
});

it('with an empty canvas should draw the same picture again', () => {
  const { surface, painter } = setUp();
  const picture = pictureOf([groupOf(textItem(20))]);
  painter.paint(picture);

  painter.forget();
  painter.paint(picture);

  expect(surface.pictures).toHaveLength(2);
});

const curve = ['C', 0, 200, 300, 200, 300, 0] as const;
const wave = { ...filled, fill: null, path: [['M', 0, 0], curve] as const };
const line = { color: 'ink', width: 2, style: 'solid' } as const;
const curved = (place: Partial<DrawGroup> = {}): DrawGroup => ({
  ...groupOf({ ...wave, stroke: line }),
  ...place,
});
const far = { bounds: { x: 9000, y: 0, width: 200, height: 200 } };

describe('with curves and another zoom', () => {
  it('ZFL-03 AK1: should cut them finer once the size on the screen has doubled', () => {
    const { surface, painter } = setUp();
    const groups = [curved()];
    painter.paint(pictureOf(groups, 0.5));
    const before = surface.formsOf('board').length;

    painter.paint(pictureOf(groups, 4));

    expect(surface.formsOf('board').length).toBeGreaterThan(2 * before);
    expect(surface.pictures).toHaveLength(2);
  });

  it('Q-01: should leave those outside the view as they are until they come into view', () => {
    const { surface, painter } = setUp();
    const groups = [curved(far)];
    painter.paint(pictureOf(groups, 0.5));
    const before = surface.formsOf('board').length;

    painter.paint(pictureOf(groups, 4));
    const outside = surface.formsOf('board').length;
    const moved = pictureOf(groups, 4);
    painter.paint({ ...moved, view: { ...moved.view, origin: { x: -36_000, y: 0 } } });

    expect(outside).toBe(before);
    expect(surface.formsOf('board').length).toBeGreaterThan(2 * before);
  });

  it('Q-01: should cut only what is clearly too coarse while the zoom still changes', () => {
    const { surface, painter } = setUp();
    const groups = [curved()];
    painter.paint(pictureOf(groups, 0.5));
    const counts = [1, 2].map((zoom) => {
      painter.paint({ ...pictureOf(groups, zoom), sharpen: false });
      return surface.formsOf('board').length;
    });

    const isWaiting = painter.paint(pictureOf(groups, 1));

    const [slightly = 0, clearly = 0] = counts;
    expect(clearly).toBeGreaterThan(slightly);
    expect(isWaiting).toBe(false);
  });

  it('Q-01: should spread them over several pictures if one has no time for all', () => {
    const { surface, painter } = setUp();
    const groups = [curved(), curved(), curved()];
    painter.paint(pictureOf(groups, 0.5));
    const hurried = { ...pictureOf(groups, 4), textBudget: -1 };

    const waiting = [1, 2, 3].map(() => painter.paint(hurried));

    expect(waiting).toEqual([true, true, false]);
    expect(surface.pictures).toHaveLength(4);
  });
});

it('with a layer moved should only pass its new offset', () => {
  const { surface, painter } = setUp();
  const groups = [groupOf(textItem(20))];
  painter.paint(pictureOf(groups));
  const before = surface.handovers;

  painter.paint(pictureOf(groups, 1, { offset: { x: 30, y: 0 } }));

  expect(surface.handovers).toBe(before);
  expect(surface.pictures.at(-1)?.[0]?.offset.x).toBe(30);
});

it('ZFL-15 AK3: with a drawing that cannot be painted should paint all others and report it once', () => {
  const report = vi.fn();
  vi.stubGlobal('reportError', report);
  const { surface, painter } = setUp();
  const broken = groupOf({ ...filled, path: [['L', 1, 1]] });
  const fine = groupOf({ ...filled, path: rectanglePath(outline) });

  painter.paint(pictureOf([broken, fine]));
  painter.paint(pictureOf([broken, fine], 1, { offset: { x: 30, y: 0 } }));

  vi.unstubAllGlobals();
  expect(surface.formsOf('board')).toEqual([form.rectangle]);
  expect(report).toHaveBeenCalledOnce();
});

it('with a layer gone should free its rectangles', () => {
  const { surface, painter } = setUp();
  painter.paint(pictureOf([groupOf(textItem(20))]));

  painter.paint({ ...pictureOf([]), layers: [] });

  expect(surface.rectangles.size).toBe(0);
});

it('with an object far out should keep its numbers small', () => {
  const { surface, painter } = setUp();
  const distant = 5_000_000;
  const group: DrawGroup = {
    ...groupOf({ ...filled, path: rectanglePath(outline) }),
    matrix: [1, 0, 0, 1, distant, distant],
  };
  const { view, ...picture } = pictureOf([group]);

  painter.paint({ ...picture, view: { ...view, origin: { x: -distant, y: -distant } } });

  const [x = Infinity] = surface.rectangles.get('board') ?? [];
  expect(Math.abs(x)).toBeLessThan(1000);
});
