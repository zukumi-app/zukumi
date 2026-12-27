import { type BoardObject } from './objects.ts';

/** Whether the object is a frame whose contents are hidden from others. */
export function isVeiled(object: BoardObject | undefined): boolean {
  return object?.kind === 'frame' && object.props.isVeiled;
}
