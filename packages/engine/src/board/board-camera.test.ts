import { fullSize } from '@zukumi/model/service';
import { expect, it, vi } from 'vitest';
import { testObject } from '../test-support.ts';
import { BoardCamera } from './board-camera.ts';
import { LaterPart } from './later-part.ts';
import * as laterParts from './later-work.ts';
import { Previews } from './previews.ts';
import { setUp } from './test-support.ts';

const far = { center: { x: 5000, y: 0 }, zoom: 1 };

function open(laterWork = new LaterPart(() => Promise.resolve(laterParts), laterParts)) {
  const { scene, selection, settings, viewport, interaction, send } = setUp(
    testObject('b', 'note', { x: 6000 }),
  );
  const page = { hidden: false };
  const surroundings = { isWriting: false };
  const camera = new BoardCamera(
    {
      ...{ scene, selection, settings, viewport, interaction, laterWork },
      previews: new Previews(scene, () => 'new'),
      request: vi.fn<() => void>(),
      whenCaughtUp: [],
      host: { ownerDocument: page },
    },
    () => surroundings.isWriting,
  );
  return {
    camera,
    viewport,
    page,
    settings,
    surroundings,
    send,
    shown: () => viewport.camera.view,
  };
}

it.each<[string, (camera: BoardCamera) => void]>([
  [
    'glideTo',
    (camera) => {
      camera.glideTo(far);
    },
  ],
  [
    'show',
    (camera) => {
      camera.show('all');
    },
  ],
  [
    'fill',
    (camera) => {
      camera.fill('b');
    },
  ],
  [
    'include',
    (camera) => {
      camera.include(['b']);
    },
  ],
  [
    'ensureVisible',
    (camera) => {
      camera.ensureVisible('b');
    },
  ],
  [
    'a click on the map',
    (camera) => {
      camera.look(far.center, false);
    },
  ],
])('with %s should glide and tell the goal at once', (_name, command) => {
  const jumping = open();
  jumping.settings.reducedMotion = true;
  command(jumping.camera);
  const { camera, viewport, shown } = open();
  const before = shown();

  command(camera);

  expect(shown()).toBe(before);
  expect(camera.view).toEqual(jumping.shown());
  viewport.camera.advance(0);
  viewport.camera.advance(500);
  expect(shown()).toEqual(jumping.shown());
});

it('with 100 % should glide', () => {
  const { camera, shown } = open();
  camera.jumpTo({ ...far, zoom: 2 });

  camera.resetZoom();

  expect([shown().zoom, camera.view.zoom]).toEqual([2, fullSize]);
});

it.each<[string, (camera: BoardCamera) => void]>([
  [
    'jumpTo',
    (camera) => {
      camera.jumpTo(far);
    },
  ],
  [
    'a drag on the map',
    (camera) => {
      camera.look(far.center, true);
    },
  ],
  [
    'the next object by keyboard',
    (camera) => {
      camera.reveal('b');
    },
  ],
  [
    'a step of the zoom',
    (camera) => {
      camera.zoomBy(1.25);
    },
  ],
  [
    'a start',
    (camera) => {
      camera.atOnce(() => {
        camera.show('all');
      });
    },
  ],
])('with %s should be there at once', (_name, command) => {
  const { camera, shown } = open();
  const before = shown();

  command(camera);

  expect(shown()).not.toEqual(before);
  expect(shown()).toBe(camera.view);
});

it('with the way there still to be loaded should jump rather than wait', () => {
  const { camera, shown } = open(new LaterPart(() => Promise.resolve(laterParts)));

  camera.glideTo(far);

  expect(shown()).toEqual(far);
});

it('with less motion wanted should jump', () => {
  const { camera, settings, shown } = open();
  settings.reducedMotion = true;

  camera.glideTo(far);

  expect(shown()).toEqual(far);
});

it('with a hidden page should be there without any picture', () => {
  const { camera, page, shown } = open();
  page.hidden = true;

  camera.glideTo(far);

  expect(shown()).toEqual(far);
});

it('with somebody writing should jump', () => {
  const { camera, surroundings, shown } = open();
  surroundings.isWriting = true;

  camera.glideTo(far);

  expect(shown()).toEqual(far);
});

it('with a step of the zoom on the way should lead to the goal with the new zoom', () => {
  const { camera, viewport, shown } = open();
  camera.glideTo(far);
  viewport.camera.advance(0);

  camera.zoomBy(2);

  expect(shown().zoom).toBeLessThan(2);
  expect(camera.view.zoom).toBe(2);
  expect(camera.view.center.x).toBeCloseTo(far.center.x);
});

it('with a press on the way should stop, and mean what is below it right then', () => {
  const { camera, viewport, send, shown } = open();
  camera.glideTo(far);
  viewport.camera.advance(0);
  viewport.camera.advance(50);
  const between = shown();

  send('pointerdown', 500, 100);

  expect(shown()).toBe(between);
  expect(camera.view).toBe(between);
});

it('with a press while a slide comes into sight should still lead to the slide', () => {
  const { camera, viewport, settings, send, shown } = open();
  settings.slide = 'b';
  camera.fill('b');
  const goal = camera.view;
  viewport.camera.advance(0);
  const between = shown();

  send('pointerdown', 500, 100);

  expect(shown()).toBe(between);
  expect(camera.view).toBe(goal);
});
