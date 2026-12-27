import { setImmediate as letOthersWork } from 'node:timers/promises';
import { withNewTexts, type BoardObject } from '@zukumi/model';
import { newTextField } from '@zukumi/model/text';

/** After so many objects, everybody else on this instance gets their turn. */
const atOnce = 100;

/** Makes the texts of new objects writable. */
export async function writableObjects(objects: readonly BoardObject[]): Promise<BoardObject[]> {
  const written: BoardObject[] = [];
  for (const object of objects) {
    written.push(withNewTexts(object, (id, _field, content) => newTextField(id, content)));
    if (written.length % atOnce === 0) await letOthersWork();
  }
  return written;
}
