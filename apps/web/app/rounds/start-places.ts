import { plainText, type BoardObject, type DocumentView, type Id, type Rect } from '@zukumi/model';
import type { BoardView } from '@zukumi/model/service';
import { visibleRect, type CanvasSize } from './visible-rect';

/** Where a round can take place, apart from the whole board. */
export interface StartPlaces {
  readonly frames: readonly { readonly id: Id; readonly title: string }[];
  /** What the moderator sees. */
  readonly view: Rect;
}

export function startPlaces(
  document: DocumentView,
  view: BoardView,
  canvas: CanvasSize,
): StartPlaces {
  const objects = [...document.ids()].flatMap((id) => document.get(id) ?? []);
  const frames = objects.filter(({ kind }) => kind === 'frame');
  return {
    frames: frames.map((frame) => ({ id: frame.id, title: titleOf(frame) })),
    view: visibleRect(view, canvas),
  };
}

function titleOf({ texts }: BoardObject): string {
  const [title] = Object.values(texts);
  return title === undefined ? '' : plainText(title.content).trim();
}
