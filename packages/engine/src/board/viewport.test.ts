import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shownAt, Viewport } from './viewport.ts';

beforeEach(() => {
  vi.useFakeTimers();
  return () => {
    vi.useRealTimers();
  };
});

function setUp({ width = 1000, height = 600, zoom = 1, pixelRatio = 1 } = {}): Viewport {
  const viewport = new Viewport();
  viewport.resize(width, height);
  viewport.pixelRatio = pixelRatio;
  viewport.camera.view = { center: { x: 0, y: 0 }, zoom };
  return viewport;
}

describe('size of the canvas', () => {
  it('with the window made larger should keep the upper left corner in place', () => {
    const viewport = setUp({ zoom: 2 });
    const before = viewport.camera.toBoard({ x: 0, y: 0 });

    viewport.resize(1400, 500);

    expect(viewport.camera.toBoard({ x: 0, y: 0 })).toEqual(before);
  });

  it('with the first real size should begin with its middle at the chosen place', () => {
    const viewport = new Viewport();

    viewport.resize(1000, 600);

    expect(viewport.camera.view.center).toEqual({ x: 0, y: 0 });
  });

  it('with a canvas folded away should not become smaller than a pixel', () => {
    const viewport = setUp();

    viewport.resize(0, 0);

    expect(viewport.camera.size).toEqual({ width: 1, height: 1 });
  });
});

describe('zoom', () => {
  it('ZFL-03 AK1: with the zoom changing should count as settled 50 ms after the last change', () => {
    const viewport = setUp();
    vi.advanceTimersByTime(1000);
    viewport.camera.view = { ...viewport.camera.view, zoom: 1.5 };
    viewport.watchZoom();

    const states = [0, 49, 1].map((time) => {
      vi.advanceTimersByTime(time);
      viewport.watchZoom();
      return viewport.isZoomSettled;
    });

    expect(states).toEqual([false, false, true]);
  });

  it('ZFL-03 AK1: with the zoom settling within a frame should finish the frame as it began', () => {
    const viewport = setUp();
    vi.advanceTimersByTime(1000);
    viewport.camera.view = { ...viewport.camera.view, zoom: 1.5 };
    viewport.watchZoom();
    vi.advanceTimersByTime(49);
    viewport.watchZoom();

    vi.advanceTimersByTime(10);
    const isSettledAtTheEnd = viewport.isZoomSettled;
    viewport.watchZoom();

    expect([isSettledAtTheEnd, viewport.isZoomSettled]).toEqual([false, true]);
  });

  it('ZFL-03 AK1: with the zoom at rest should lay the board on whole device pixels', () => {
    const viewport = setUp({ width: 1001, pixelRatio: 1.25 });
    const resting = viewport.pixels.origin.x;
    viewport.camera.view = { ...viewport.camera.view, zoom: 1.1 };
    viewport.watchZoom();

    const zooming = viewport.pixels.origin.x;

    expect([resting, zooming]).toEqual([626, 625.625]);
  });
});

it('ZFL-05: with an offset between device pixels should move to the nearest one', () => {
  const viewport = setUp({ zoom: 2, pixelRatio: 2 });

  expect(viewport.snap({ x: 10.1, y: -3.2 })).toEqual({ x: 10, y: -3.25 });
});

it('with a point on the board should name its place in the picture in CSS pixels', () => {
  const { pixels } = setUp({ zoom: 2, pixelRatio: 2 });

  expect(shownAt(pixels, { x: 10, y: -20 })).toEqual({ x: 520, y: 260 });
});
