import type { Portrait } from '@zukumi/engine';
import type { Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { shallowRef, type ShallowRef } from 'vue';
import { failureCode, requestFile } from '../api/request';
import { attemptPause, isPassing } from '../media/passing';
import { currentMe } from '../session/session';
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

/** The same for the canvas, null for somebody without one. */
export function portraitOf({ id, picture }: PersonRef): Portrait | null {
  // Guests of a link may not load pictures.
  if (picture === undefined || currentMe.value?.board !== null) return null;
  const path = pathOf(id, picture);
  return { key: path, load: () => loadRound(path) };
}

async function loadRound(path: string): Promise<ImageBitmap> {
  const { signal } = asking;
  const whole = await createImageBitmap(await requestUntilThere(path, signal));
  try {
    signal.throwIfAborted();
    return cutRound(whole);
  } finally {
    whole.close();
  }
}

/** The canvas never asks again for what has failed, so whatever can pass is waited for. */
async function requestUntilThere(path: string, signal: AbortSignal): Promise<Blob> {
  for (;;) {
    try {
      return await requestFile(path, signal);
    } catch (error) {
      if (signal.aborted || !isPassing(failureCode(error))) throw error;
      await pause(signal);
      signal.throwIfAborted();
    }
  }
}

/** Shorter once the person leaves. */
function pause(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const goOn = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', goOn);
      resolve();
    };
    const timer = setTimeout(goOn, attemptPause);
    signal.addEventListener('abort', goOn);
  });
}

/** The middle of the picture as a circle. Its corners let the board through. */
function cutRound(whole: ImageBitmap): ImageBitmap {
  const { width, height } = whole;
  const side = Math.min(width, height);
  const canvas = new OffscreenCanvas(side, side);
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('There is no canvas for the picture of a person.');
  context.arc(side / 2, side / 2, side / 2, 0, 2 * Math.PI);
  context.clip();
  context.drawImage(whole, (side - width) / 2, (side - height) / 2);
  return canvas.transferToImageBitmap();
}

/** Without the picture, the initials stay, and the next place that needs it asks again. */
async function load(path: string, shown: ShallowRef<string | null>): Promise<void> {
  const { signal } = asking;
  try {
    const picture = await requestFile(path, signal);
    if (!signal.aborted) shown.value = URL.createObjectURL(picture);
  } catch {
    if (!signal.aborted) pictures.delete(path);
  }
}
