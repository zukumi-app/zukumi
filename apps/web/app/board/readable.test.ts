import type { Rect } from '@zukumi/model';
import { fullSize, type BoardView } from '@zukumi/model/service';
import { expect, it, vi } from 'vitest';
import { showReadably } from './readable';
import { boardObject } from './test-support';

const phone = { width: 400, height: 800 };
const objects = [
  boardObject('note', {}, { id: 'below' }),
  boardObject('note', {}, { id: 'corner' }),
  boardObject('frame', { position: 'b' }, { id: 'second' }),
  boardObject('frame', { position: 'a' }, { id: 'first' }),
];
const notes = objects.slice(0, 2);
const bounds: Record<string, Rect> = {
  below: { x: 0, y: 900, width: 200, height: 200 },
  corner: { x: 100, y: 100, width: 200, height: 200 },
  second: { x: 0, y: 0, width: 800, height: 800 },
  first: { x: 1_000, y: 0, width: 800, height: 800 },
};
const boundsOf = (id: string) => bounds[id] ?? null;

/** Shows each target at the given zoom. */
function cameraWith(zooms: Record<string, number>) {
  const camera = {
    view: { center: { x: 7, y: 7 }, zoom: 1 },
    show: vi.fn((target: 'all' | readonly string[]) => {
      camera.view = { ...camera.view, zoom: zooms[String(target)] ?? 1 };
    }),
    jumpTo: vi.fn((view: BoardView) => {
      camera.view = view;
    }),
  };
  return camera;
}

it('ZFL-02 AK4: with everything large enough should show everything', () => {
  const camera = cameraWith({ all: 0.25 });

  showReadably(camera, 'all', { objects, boundsOf, canvas: phone });

  expect(camera.show).toHaveBeenCalledExactlyOnceWith('all');
});

it('ZFL-02 AK4: with everything too small to read should show the first frame', () => {
  const camera = cameraWith({ all: 0.07, first: 0.4 });

  showReadably(camera, 'all', { objects, boundsOf, canvas: phone });

  expect(camera.show).toHaveBeenLastCalledWith(['first']);
  expect(camera.view.zoom).toBe(0.4);
});

it('ZFL-02 AK4: with a frame too large as well should begin at its corner in a readable size', () => {
  const camera = cameraWith({ all: 0.07, first: 0.1 });

  showReadably(camera, 'all', { objects, boundsOf, canvas: phone });

  expect(camera.view).toEqual({ center: { x: 1_608, y: 1_408 }, zoom: 0.25 });
});

it('ZFL-02 AK4: with no frame should show what lies at the top left, never enlarged', () => {
  const camera = cameraWith({ all: 0.07, corner: 1.6 });

  showReadably(camera, 'all', { objects: notes, boundsOf, canvas: phone });

  expect(camera.show).toHaveBeenLastCalledWith(['corner']);
  expect(camera.view.zoom).toBe(fullSize);
});

it('ZFL-02 AK4: with nothing on the board should leave it at that', () => {
  const camera = cameraWith({ all: 0.02 });

  showReadably(camera, 'all', { objects: [], boundsOf, canvas: phone });

  expect(camera.show).toHaveBeenCalledOnce();
  expect(camera.jumpTo).not.toHaveBeenCalled();
});

it('ZFL-02 AK4: with an object whose size is not known yet should begin with one that is', () => {
  const camera = cameraWith({ all: 0.07, corner: 0.5 });
  const unknown = boardObject('note', {}, { id: 'unknown' });

  showReadably(camera, 'all', { objects: [unknown, ...notes], boundsOf, canvas: phone });

  expect(camera.show).toHaveBeenLastCalledWith(['corner']);
});

it('ZFL-02 AK4: with no size known at all should leave it at everything', () => {
  const camera = cameraWith({ all: 0.07 });

  showReadably(camera, 'all', { objects: notes, boundsOf: () => null, canvas: phone });

  expect(camera.show).toHaveBeenCalledExactlyOnceWith('all');
});
