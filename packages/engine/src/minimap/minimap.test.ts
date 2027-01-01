import { describe, expect, it, vi } from 'vitest';
import type { Theme } from '../contract.ts';
import type { ColorName, DrawGroup, DrawItem } from '../kinds/draw-item.ts';
import type { Figure } from '../kinds/kind-view.ts';
import { createPalette } from '../render/palette.ts';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import { mapViewOf, pointOnBoard, rectOnMap } from './map-view.ts';
import { drawObjects, drawSigns, Minimap, type MapPicture } from './minimap.ts';
import { TestMapCanvas, testSurface } from './test-support.ts';

const size = { width: 212, height: 112 };
const visible = { x: 0, y: 0, width: 1_000, height: 500 };

function group(item: DrawItem, x = 0): DrawGroup {
  return {
    object: 'a',
    matrix: [1, 0, 0, 1, x, 0],
    bounds: { x, y: 0, width: 200, height: 200 },
    opacity: 1,
    items: [item],
  };
}

function paper(color: ColorName): DrawItem {
  return { type: 'paper', width: 200, height: 200, scale: 1, color };
}

function picture(values: Partial<MapPicture> = {}): MapPicture {
  return {
    revision: 0,
    groups: () => [],
    content: null,
    visible,
    people: [],
    palette: { css: (name) => name },
    ...values,
  };
}

/** Writes down what is drawn, with the colour at that moment. */
class Recorder {
  readonly drawn: string[] = [];
  fillStyle = '';
  strokeStyle = '';
  globalAlpha = 1;
  lineWidth = 1;

  clearRect(): void {
    this.drawn.length = 0;
  }
  setTransform(): void {
    this.drawn.length = 0;
  }
  beginPath(): void {
    this.lineWidth = 1;
  }
  arc(x: number, y: number): void {
    this.drawn.push(`person ${this.fillStyle} ${String(x)} ${String(y)}`);
  }
  fill(): void {
    this.lineWidth = 1;
  }
  fillRect(...rect: number[]): void {
    this.drawn.push(`object ${this.fillStyle} ${rect.join(' ')}`);
  }
  strokeRect(...rect: number[]): void {
    this.drawn.push(`view ${this.strokeStyle} ${rect.join(' ')}`);
  }
}

describe('map view', () => {
  it('ZFL-02 AK3: with content beyond the screen should fit both into the map', () => {
    const content = { x: -1_000, y: 0, width: 200, height: 200 };

    const view = mapViewOf(content, visible, size);

    expect(rectOnMap(view, content).x).toBeCloseTo(6);
    expect(rectOnMap(view, visible).x + rectOnMap(view, visible).width).toBeCloseTo(206);
  });

  it('ZFL-02 AK3: with an empty board should show the visible part', () => {
    expect(rectOnMap(mapViewOf(null, visible, size), visible)).toEqual({
      x: 6,
      y: 6,
      width: 200,
      height: 100,
    });
  });

  it('ZFL-02 AK3: with a point on the map should find the same point of the board', () => {
    const view = mapViewOf(null, visible, size);
    const { x, y } = rectOnMap(view, { x: 730, y: 120, width: 0, height: 0 });

    const point = pointOnBoard(view, { x, y });

    expect(point.x).toBeCloseTo(730);
    expect(point.y).toBeCloseTo(120);
  });
});

function draw(values: Partial<MapPicture>): string[] {
  const recorder = new Recorder();
  const view = mapViewOf(null, visible, size);
  drawObjects(recorder, picture(values), view);
  drawSigns(recorder, picture(values), view);
  return recorder.drawn;
}

it('ZFL-02 AK3: with objects and people should draw them below the visible part', () => {
  const drawn = draw({
    groups: () => [group(paper('note-straw'))],
    people: [{ at: { x: 500, y: 250 }, color: 'person-ocean' }],
  });

  expect(drawn).toEqual([
    'object note-straw 6 6 40 40',
    'person person-ocean 106 56',
    'view selection 6 6 200 100',
  ]);
});

it('with a shape without fill should use the colour of its line', () => {
  const stroke = { color: 'line-brick', width: 2, style: 'solid' } as const;

  const [shape] = draw({ groups: () => [group({ type: 'path', path: [], fill: null, stroke })] });

  expect(shape).toContain('line-brick');
});

const plum: Figure = {
  label: 'Person A',
  initials: 'PB',
  picture: null,
  color: 'plum',
  isHere: true,
};
/** The colour of each figure on the map, for the people given. */
function figures(theme: Theme, figureOf: (person: string) => Figure | null): string[] {
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.setCaptionTools({ language: 'en', personName: () => null, figureOf });
  const people = ['p1', 'p2'].map((person) => testObject(person, 'person_figure', { person }));
  scene.load(new TestDocument(...people));
  const groups = scene.layers.map((entry) => scene.groupOf(entry));
  const drawn = draw({ groups: () => groups, palette: createPalette(theme) });
  return drawn.flatMap((each) => /^object (.+?) -?[\d.]+ /.exec(each)?.[1] ?? []);
}

it.each(['light', 'dark'] as const)(
  'ZFL-02 AK3, WRK-09 AK4: with figures on a %s board should show each in the colour of its person',
  (theme) => {
    const palette = createPalette(theme);
    const ocean: Figure = { ...plum, color: 'ocean' };

    const shown = figures(theme, (person) => (person === 'p1' ? plum : ocean));

    expect(shown.toSorted()).toEqual(
      [palette.css('person-plum'), palette.css('person-ocean')].toSorted(),
    );
  },
);

it.each(['light', 'dark'] as const)(
  'WRK-04 AK13: with nobody to be recognised on a %s board should colour all figures alike',
  (theme) => {
    const pale = createPalette(theme).css('ink-soft');

    expect(figures(theme, () => null)).toEqual([pale, pale]);
  },
);

it('with a tiny object should keep it visible', () => {
  const tiny = { ...group(paper('note-mint')), bounds: { x: 0, y: 0, width: 1, height: 1 } };

  expect(draw({ groups: () => [tiny] })[0]).toBe('object note-mint 6 6 1.5 1.5');
});

function setUp(): {
  minimap: Minimap;
  looks: { x: number; y: number }[];
  send: (type: string, x: number, y: number, button?: number) => void;
} {
  const canvas = new TestMapCanvas(size, () => new Recorder());
  const looks: { x: number; y: number }[] = [];
  const minimap = new Minimap(testSurface(canvas, new Recorder()), ({ x, y }) => {
    looks.push({ x: Math.round(x), y: Math.round(y) });
  });
  minimap.draw(picture(), 2);
  return {
    minimap,
    looks,
    send(type, offsetX, offsetY, button = 0) {
      canvas.dispatchEvent(
        Object.assign(new Event(type), { offsetX, offsetY, button, pointerId: 1 }),
      );
    },
  };
}

it('ZFL-02 AK3: with a click should look at this place', () => {
  const { looks, send } = setUp();

  send('pointerdown', 106, 56);

  expect(looks).toEqual([{ x: 500, y: 250 }]);
});

it('ZFL-02 AK3: with dragging should follow the pointer until it is released', () => {
  const { looks, send } = setUp();

  send('pointerdown', 6, 6);
  send('pointermove', 26, 6);
  send('pointerup', 26, 6);
  send('pointermove', 100, 6);

  expect(looks).toEqual([
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ]);
});

it('ZFL-02 AK3: with the view leaving the map while dragging should keep its scale', () => {
  const { minimap, looks, send } = setUp();
  send('pointerdown', 6, 6);

  minimap.draw(picture({ visible: { ...visible, x: -5_000 } }), 2);
  send('pointermove', 26, 6);

  expect(looks.at(-1)).toEqual({ x: 100, y: 0 });
});

it('with another button should not move the view', () => {
  const { looks, send } = setUp();

  send('pointerdown', 106, 56, 2);

  expect(looks).toEqual([]);
});

it('with a removed map should not react any more', () => {
  const { minimap, looks, send } = setUp();

  minimap.destroy();
  send('pointerdown', 106, 56);

  expect(looks).toEqual([]);
});

it.each([
  ['a hidden map', 0, { width: 0, height: 0 }],
  ['a map to be seen', 1, size],
])('with %s should lay down the objects %i times', (...[, times, room]) => {
  const show = vi.fn<() => void>();
  const canvas = new TestMapCanvas(room, () => new Recorder());

  new Minimap(testSurface(canvas, new Recorder(), show), () => undefined).draw(picture(), 2);

  expect(show).toHaveBeenCalledTimes(times);
});
