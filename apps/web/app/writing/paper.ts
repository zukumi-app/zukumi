import type { BoardObject } from '@zukumi/model';

/** Whether text stands on paper, where its colours are darker than on the board. */
export function isOnPaper(object: BoardObject): boolean {
  if (object.kind === 'shape') return object.props.fill !== 'none';
  return object.kind === 'note' || object.kind === 'card';
}
