import type { BoardObject, Id, Rect } from '@zukumi/model';
import { loadPreview } from '../api/board-content';
import { outlineIn } from '../shapes/outline';
import { previewItems, previewView, type PreviewItem } from './preview';

export interface PictureItem extends PreviewItem {
  /** Path of a shape, `null` for everything that is drawn as a rectangle. */
  readonly outline: string | null;
}

export interface Picture {
  readonly items: readonly PictureItem[];
  readonly viewBox: string;
}

/** Everything needed to draw a small picture of the board. `null` if there is nothing on it. */
export async function loadPicture(board: Id): Promise<Picture | null> {
  const objects = await loadPreview(board);
  if (objects.length === 0) return null;
  return pictureOf(objects, previewView(previewItems(objects)));
}

/** A part of a board in small. */
export function pictureOf(objects: readonly BoardObject[], { x, y, width, height }: Rect): Picture {
  return {
    items: previewItems(objects).map((item) => ({
      ...item,
      outline: item.kind === 'shape' ? outlineIn(item.variant, item.rect) : null,
    })),
    viewBox: [x, y, width, height].join(' '),
  };
}
