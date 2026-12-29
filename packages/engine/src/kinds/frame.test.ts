import type { FrameProps, ObjectOf } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { nothingLaidOut, richText, testMeasure, testObject } from '../test-support.ts';
import { layoutText, plainParagraph } from '../text/index.ts';
import type { DrawItem, LaidOutText } from './draw-item.ts';
import { frameView } from './frame.ts';

function frame(props: Partial<FrameProps> = {}, title = ''): ObjectOf<'frame'> {
  // The kind is known here, which the common helper cannot say.
  return testObject('f', 'frame', { width: 400, height: 300, ...props }, title);
}

function draw(object: ObjectOf<'frame'>, title = ''): DrawItem[] {
  const paragraphs = richText(title).content.map(({ content }) => content?.[0]?.text ?? '');
  const place = frameView.textBox(object, 'text', [], { sizeOf: nothingLaidOut });
  const laidOut: LaidOutText = {
    paragraphs,
    boxWidth: place.width,
    layout: layoutText(paragraphs.map(plainParagraph), place, testMeasure, () => []),
  };
  return frameView.draw(object, {
    way: [],
    text: () => laidOut,
    expanded: false,
    sizeOf: nothingLaidOut,
    height: 0,
  });
}

function titlesOf(items: DrawItem[]): Extract<DrawItem, { type: 'text' }>[] {
  return items.filter((item) => item.type === 'text');
}

function hit(object: ObjectOf<'frame'>, x: number, y: number): string | null {
  return (
    frameView.hit(object, { x, y }, 6, { width: 0, height: 300, way: [], sizeOf: nothingLaidOut })
      ?.type ?? null
  );
}

describe('drawing', () => {
  it('OBJ-05: with a fill should draw it with the line of frames', () => {
    const [area] = draw(frame({ fill: 'mint' }));

    expect(area).toMatchObject({
      type: 'path',
      fill: 'note-mint',
      stroke: { color: 'frame-line', width: 1, style: 'solid' },
    });
  });

  it('OBJ-05: without a fill should leave the board visible', () => {
    expect(draw(frame({ fill: 'none' }))[0]).toMatchObject({ fill: null });
  });

  it('OBJ-05: with a title should place it above the frame', () => {
    const [title] = titlesOf(draw(frame(), 'Rückblick'));

    // One line of 34 and a gap of 8.
    expect(title).toMatchObject({ x: 0, y: -42, color: 'ink-soft' });
  });

  it('ZFL-03 AK2: with the board far away should draw the title larger, right above the frame', () => {
    const object = frame({}, 'Rückblick');
    const place = frameView.textBox(object, 'text', [], { sizeOf: nothingLaidOut, titleScale: 4 });
    const extent = frameView.extent?.(object, {
      width: 0,
      height: 300,
      way: [],
      sizeOf: nothingLaidOut,
      titleScale: 4,
    });

    // Its lower edge keeps its distance in relation to its size.
    const lowerEdge = (place.y + (place.height ?? 0)) * place.scale;
    expect(place.scale * 26).toBe(4 * 16);
    expect(lowerEdge).toBeCloseTo(-8 * place.scale);
    expect(extent?.y).toBe(place.y * place.scale);
    expect(place.width * place.scale).toBeLessThanOrEqual(object.props.width);
  });

  it('OBJ-05: with a title longer than the frame should show one line and three dots', () => {
    const [first, more, ...others] = titlesOf(draw(frame({ width: 189 }), 'Plan fürs Frühjahr'));

    // Up to 12 letters fit beside the dots.
    expect(first?.text.layout.lines).toMatchObject([{ start: 0, end: 9 }]);
    expect(more).toMatchObject({ x: 117, text: { paragraphs: ['…'] } });
    expect(others).toEqual([]);
  });

  it('OBJ-05: with a long title from right to left should put the dots right beside its line', () => {
    const narrow = frame({ width: 189, density: 'compact' });
    const [first, more] = titlesOf(draw(narrow, 'תוכנית לאביב הקרוב והבא'));

    // The box of the title is 16 narrower than the frame, and the dots are 16 wide.
    const start = 173 - (first?.text.layout.lines[0]?.width ?? 0) - 16;
    expect(more).toMatchObject({ x: start, text: { paragraphs: ['…'], boxWidth: 16 } });
  });

  it('OBJ-05: without a title should draw the frame only', () => {
    expect(draw(frame())).toHaveLength(1);
  });
});

describe('hits', () => {
  it('ZFL-04 AK4: with a point within the frame should leave it to the content', () => {
    expect(hit(frame({ fill: 'mint' }), 200, 150)).toBeNull();
  });

  it('ZFL-04 AK4: with a point at the edge should hit the frame', () => {
    expect([hit(frame(), 3, 150), hit(frame(), 200, 305)]).toEqual(['edge', 'edge']);
  });

  it('ZFL-04 AK4: with a point on the title should hit the frame', () => {
    expect(hit(frame({}, 'Rückblick'), 40, -18)).toBe('body');
  });

  it('ZFL-04 AK4: with a point beside a short title should hit nothing', () => {
    expect(hit(frame({}, 'Rückblick'), 300, -18)).toBeNull();
  });
});
