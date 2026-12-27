import type { BoardObject, Id } from '@zukumi/model';
import { pictureOf, type Picture } from '../overview/picture';
import type { Frame } from './frame-order';

/** A picture this small shows no more. */
const mostObjects = 100;

/** Draws a frame again only if the frame or something in it has changed. */
export class FramePictures {
  readonly #made = new Map<Id, { from: readonly BoardObject[]; picture: Picture }>();

  of(frame: Frame, content: readonly BoardObject[]): Picture {
    const from = [frame, ...content.slice(0, mostObjects)];
    const known = this.#made.get(frame.id);
    if (known !== undefined && isSame(known.from, from)) return known.picture;
    const picture = pictureOf(from, frame.props);
    this.#made.set(frame.id, { from, picture });
    return picture;
  }
}

function isSame(a: readonly BoardObject[], b: readonly BoardObject[]): boolean {
  return a.length === b.length && a.every((object, index) => object === b[index]);
}
