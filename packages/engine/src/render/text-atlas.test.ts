import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { intersects } from '../geometry.ts';
import type { Rect } from '@zukumi/model';
import type { LaidOutText } from '../kinds/draw-item.ts';
import { testMeasure } from '../test-support.ts';
import { fixedSize, layoutText, plainParagraph, type TextMeasure } from '../text/index.ts';
import { type PixelView, TextAtlas, type TextRequest, type TextTile } from './text-atlas.ts';

const VIEW: PixelView = {
  scale: 1,
  origin: { x: 0, y: 0 },
  width: 1900,
  height: 1900,
  pixelRatio: 1,
};
const PLENTY = 1000;

const width = (text: string, fontSize: number): number => (text.length * fontSize) / 2;
/** Faster than counting what people see as one character. */
const measure: TextMeasure = { ...testMeasure, width, advance: width };

/** Accepts everything that drawing a text calls. */
function createCanvas(): HTMLCanvasElement {
  const ignored = () => undefined;
  const context = Object.fromEntries(
    ['save', 'restore', 'scale', 'setTransform', 'clearRect', 'beginPath', 'rect', 'clip'].map(
      (name) => [name, ignored],
    ),
  );
  return {
    width: 0,
    height: 0,
    getContext: () => ({ ...context, fillText: ignored }),
  } as unknown as HTMLCanvasElement;
}

function setUp(pages: number): { atlas: TextAtlas } {
  return { atlas: new TextAtlas(createCanvas(), measure, pages, () => undefined) };
}

function createText(lines: number): LaidOutText {
  const paragraphs = Array.from({ length: lines }, () => 'm'.repeat(180));
  const box = { width: 2000, height: null, align: 'start' as const, attempts: fixedSize(20) };
  return {
    paragraphs,
    layout: layoutText(paragraphs.map(plainParagraph), box, measure, () => []),
    boxWidth: 2000,
  };
}

function requestFor(text: LaidOutText, color = 'black'): TextRequest {
  return { text, color, inkOf: String, x: 0, y: 0, scale: 1, isWhole: false };
}

/** So many lines fill a page. */
const LARGE = 70;

describe('text atlas', () => {
  it('with a text drawn should have a sharp picture of it', () => {
    const { atlas } = setUp(1);
    const request = requestFor(createText(1));

    atlas.draw([request], VIEW, PLENTY);

    expect(atlas.look(request, VIEW)).toBe('sharp');
    expect(atlas.pictureOf(request.text).version).toBeGreaterThan(0);
  });

  it('with another zoom should call the picture blurred', () => {
    const { atlas } = setUp(1);
    const request = requestFor(createText(1));
    atlas.draw([request], VIEW, PLENTY);

    expect(atlas.look(request, { ...VIEW, scale: 1.1 })).toBe('blurred');
  });

  it('with the view moved by whole pixels should keep the picture', () => {
    const { atlas } = setUp(1);
    const request = requestFor(createText(1));
    atlas.draw([request], VIEW, PLENTY);

    expect(atlas.look(request, { ...VIEW, origin: { x: 37, y: -12 } })).toBe('sharp');
  });

  it('with no time left should leave texts for the next frame', () => {
    const { atlas } = setUp(1);

    const isWaiting = atlas.draw([requestFor(createText(1))], VIEW, -1);

    expect(isWaiting).toBe(true);
  });

  it('with a full atlas should drop the text nobody has seen for the longest time', () => {
    const { atlas } = setUp(2);
    const [first, second, third] = [createText(LARGE), createText(LARGE), createText(LARGE)].map(
      (text) => requestFor(text),
    ) as [TextRequest, TextRequest, TextRequest];
    for (const request of [first, second]) {
      atlas.beginFrame();
      atlas.draw([request], VIEW, PLENTY);
    }

    atlas.beginFrame();
    atlas.draw([third], VIEW, PLENTY);

    expect([first, second, third].map((request) => atlas.look(request, VIEW))).toEqual([
      'missing',
      'sharp',
      'sharp',
    ]);
  });

  it('with visible texts filling the atlas should leave bars instead of dropping one', () => {
    const { atlas } = setUp(1);
    const [seen, late] = [requestFor(createText(LARGE)), requestFor(createText(LARGE))];
    atlas.beginFrame();
    atlas.draw([seen], VIEW, PLENTY);

    const isWaiting = atlas.draw([late], VIEW, PLENTY);

    expect([isWaiting, atlas.look(seen, VIEW), atlas.look(late, VIEW)]).toEqual([
      false,
      'sharp',
      'missing',
    ]);
  });

  it('with texts coming and going should keep visible ones and never let two overlap', () => {
    const frame = fc.record({
      shown: fc.subarray([0, 1, 2, 3, 4, 5]),
      color: fc.constantFrom('black', 'white'),
    });

    const texts = [20, 40, LARGE, 40, 20, LARGE].map(createText);

    fc.assert(
      fc.property(fc.array(frame, { maxLength: 30 }), (frames) => {
        const { atlas } = setUp(3);
        for (const { shown, color } of frames) {
          const requests = shown.map((index) => requestFor(texts[index] ?? createText(1), color));
          atlas.beginFrame();
          const [sharp, others] = [true, false].map((isSharp) =>
            requests.filter((request) => (atlas.look(request, VIEW) === 'sharp') === isSharp),
          );
          atlas.draw(others ?? [], VIEW, PLENTY);

          expect(sharp?.map((request) => atlas.look(request, VIEW))).toEqual(
            sharp?.map(() => 'sharp'),
          );
          expect(overlapsOf(texts, atlas)).toEqual([]);
        }
      }),
      { seed: 7, numRuns: 300 },
    );
  });
});

function overlapsOf(texts: readonly LaidOutText[], atlas: TextAtlas): unknown[] {
  const tiles = texts.flatMap((text) => [...atlas.pictureOf(text).tiles]);
  return tiles.filter((tile, index) =>
    tiles
      .slice(index + 1)
      .some((other) => other.page === tile.page && intersects(onPage(other), onPage(tile))),
  );
}

function onPage({ texture: [x, y, width, height] }: TextTile): Rect {
  return { x, y, width, height };
}
