import type { Id } from '@zukumi/model';
import { shallowRef, type ShallowRef } from 'vue';
import { requestFile } from '../api/request';
import { whenPersonLeaves } from '../session/tab-memory';

type Shown = Readonly<ShallowRef<string | null>>;

const pictures = new Map<string, ShallowRef<string | null>>();
let asking = new AbortController();

whenPersonLeaves(() => {
  asking.abort();
  asking = new AbortController();
  for (const { value } of pictures.values()) if (value !== null) URL.revokeObjectURL(value);
  pictures.clear();
});

const pathOf = (person: Id, picture: Id): string => `/api/accounts/${person}/picture/${picture}`;

/** Whether some place has asked for it already, so that asking again costs nothing. */
export const isPictureKnown = (person: Id, picture: Id): boolean =>
  pictures.has(pathOf(person, picture));

/**
 * Address of the picture in the memory of this tab, `null` until it is there. A person stands in many
 * places, so each picture is loaded once, and nothing of it stays when somebody signs out.
 */
export function personPicture(person: Id, picture: Id): Shown {
  const path = pathOf(person, picture);
  const known = pictures.get(path);
  if (known !== undefined) return known;
  const shown = shallowRef<string | null>(null);
  pictures.set(path, shown);
  void load(path, shown);
  return shown;
}

/** Without the picture, the figure stays, and the next place that needs it asks again. */
async function load(path: string, shown: ShallowRef<string | null>): Promise<void> {
  const { signal } = asking;
  try {
    const picture = await requestFile(path, signal);
    if (!signal.aborted) shown.value = URL.createObjectURL(picture);
  } catch {
    if (!signal.aborted) pictures.delete(path);
  }
}
