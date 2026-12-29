import type { BoardObject, Id, Rect } from '@zukumi/model';
import { fullSize, type BoardView } from '@zukumi/model/service';
import { framesInOrder } from '../frames/frame-order';
import type { CanvasSize } from '../rounds/visible-rect';

/** Below this zoom nobody can read what is written. */
const least = 0.25;
/** CSS pixels, enough for the title above a frame. */
const margin = 48;

/** What a board shows as long as nothing is on it. */
export const emptyView: BoardView = { center: { x: 0, y: 0 }, zoom: fullSize };

interface Camera {
  readonly view: BoardView;
  show: (target: 'all' | readonly Id[]) => void;
  jumpTo: (view: BoardView) => void;
}

export interface Contents {
  readonly objects: readonly BoardObject[];
  readonly boundsOf: (id: Id) => Rect | null;
  readonly canvas: CanvasSize;
}

/**
 * Shows everything, unless it would be too small to read. Then the first frame is shown, or without
 * frames what lies at the top left.
 */
export function showReadably(
  camera: Camera,
  target: 'all' | readonly Id[],
  { objects, boundsOf, canvas }: Contents,
): void {
  camera.show(target);
  if (camera.view.zoom >= least) return;
  const first = framesInOrder(objects)[0]?.id ?? topLeftOf(objects, boundsOf);
  const rect = first === undefined ? null : boundsOf(first);
  if (first === undefined || rect === null) return;
  showUpToFullSize(camera, [first]);
  if (camera.view.zoom >= least) return;
  camera.jumpTo({
    center: {
      x: rect.x + (canvas.width / 2 - margin) / least,
      y: rect.y + (canvas.height / 2 - margin) / least,
    },
    zoom: least,
  });
}

export function showUpToFullSize(camera: Camera, objects: readonly Id[]): void {
  camera.show(objects);
  const { center, zoom } = camera.view;
  if (zoom > fullSize) camera.jumpTo({ center, zoom: fullSize });
}

function topLeftOf(
  objects: readonly BoardObject[],
  boundsOf: Contents['boundsOf'],
): Id | undefined {
  const distanceOf = ({ id }: BoardObject) => {
    const rect = boundsOf(id);
    return rect === null ? Infinity : rect.x + rect.y;
  };
  return objects.toSorted((a, b) => distanceOf(a) - distanceOf(b))[0]?.id;
}
