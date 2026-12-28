import * as Y from 'yjs';
import { isParagraph } from './document.ts';
import type { Effort } from './effort.ts';

type Deleted = ReturnType<typeof Y.decodeUpdate>['ds'];

/**
 * Whether an update joins paragraphs without knowing everything in them. Whoever deletes one names each
 * character they have seen, so anything else is what others have written meanwhile. Whoever deletes all
 * of them means to replace the text, whatever it says by now.
 *
 * Has to be asked before the update is applied.
 */
export function deletesUnseen(fragment: Y.XmlFragment, deleted: Deleted, effort: Effort): boolean {
  const paragraphs = fragment.toArray().filter(isParagraph);
  effort.spend(paragraphs.length);
  const joined = paragraphs.filter(
    ({ _item: item }) => item !== null && Y.isDeleted(deleted, item.id),
  );
  if (joined.length === paragraphs.length) return false;
  return joined.some(
    (paragraph) => !charactersIn(paragraph, effort).every((item) => isNamed(item, deleted)),
  );
}

/** An item can hold several characters, of which only some may be known. */
function isNamed({ id, length }: Y.Item, deleted: Deleted): boolean {
  const last = Y.createID(id.client, id.clock + length - 1);
  return Y.isDeleted(deleted, id) && Y.isDeleted(deleted, last);
}

function charactersIn(paragraph: Y.XmlElement, effort: Effort): Y.Item[] {
  const found: Y.Item[] = [];
  for (const text of paragraph.toArray().filter((node) => node instanceof Y.XmlText)) {
    for (let item = text._start; item !== null; item = item.right) {
      effort.spend(1);
      if (!item.deleted && item.content instanceof Y.ContentString) found.push(item);
    }
  }
  return found;
}
