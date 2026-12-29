import { describe, expect, it } from 'vitest';
import { Camera } from './camera.ts';
import { glideBetween } from './glide.ts';

const size = { width: 1000, height: 500 };
const here = { center: { x: 0, y: 0 }, zoom: 1 };
const near = { center: { x: 300, y: 0 }, zoom: 1 };
const far = { center: { x: 90_000, y: 0 }, zoom: 1 };

function setUp(): Camera {
  const camera = new Camera();
  camera.size = size;
  camera.view = here;
  return camera;
}

function glideTo(camera: Camera, view: typeof here): void {
  camera.glide(() => {
    camera.view = view;
  }, glideBetween);
}

describe('way of a glide', () => {
  it('with a longer way should take longer, but never more than 400 ms', () => {
    const [short, long] = [glideBetween(here, near, size), glideBetween(here, far, size)];

    expect(short.duration).toBeGreaterThanOrEqual(200);
    expect(short.duration).toBeLessThan(long.duration);
    expect(long.duration).toBe(400);
  });

  it('with a way beyond the screen should zoom out in between', () => {
    expect(glideBetween(here, far, size).at(0.3).zoom).toBeLessThan(0.5);
    expect(glideBetween(here, near, size).at(0.3).zoom).toBeCloseTo(1);
  });

  it('should come softly to rest', () => {
    const { at } = glideBetween(here, near, size);

    expect(at(0.5).center.x).toBeGreaterThan(200);
    expect(at(1).center.x - at(0.9).center.x).toBeLessThan(1);
  });

  it('with another zoom should lead to the place without a detour', () => {
    const { at } = glideBetween(here, { center: { x: 300, y: 0 }, zoom: 2 }, size);
    const places = [0, 0.2, 0.4, 0.6, 0.8, 1].map((share) => at(share).center.x);

    expect(places).toEqual(places.toSorted((a, b) => a - b));
    expect(places.at(-1)).toBeCloseTo(300);
  });
});

describe('gliding camera', () => {
  it('should know the goal at once and end exactly there', () => {
    const camera = setUp();
    glideTo(camera, near);

    expect([camera.view, camera.goal]).toEqual([here, near]);
    expect(camera.advance(1000)).toBe(true);
    expect(camera.view.center.x).toBeGreaterThan(0);
    expect(camera.advance(2000)).toBe(false);
    expect(camera.view).toBe(near);
  });

  it('with another command on the way should go on from where it is', () => {
    const camera = setUp();
    glideTo(camera, near);
    camera.advance(1000);
    camera.advance(1060);
    const between = camera.view;

    glideTo(camera, here);

    expect(camera.view).toBe(between);
    expect(camera.goal).toEqual(here);
  });

  it('with the same command again should not start anew', () => {
    const camera = setUp();
    glideTo(camera, near);
    camera.advance(1000);
    glideTo(camera, { ...near });

    expect(camera.advance(1000 + 400)).toBe(false);
    expect(camera.view).toEqual(near);
  });

  it('with a pan on the way should stay where the hand has put it', () => {
    const camera = setUp();
    glideTo(camera, near);
    camera.advance(1000);
    const { x } = camera.view.center;

    camera.pan({ x: 10, y: 0 });

    expect(camera.advance(1100)).toBe(false);
    expect(camera.view.center.x).toBeCloseTo(x - 10);
    expect(camera.goal).toBe(camera.view);
  });

  it('with a press on the way should stop right there', () => {
    const camera = setUp();
    glideTo(camera, near);
    camera.advance(1000);
    const between = camera.view;

    camera.halt();

    expect([camera.view, camera.goal]).toEqual([between, between]);
  });
});
