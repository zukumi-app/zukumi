import type { Id } from '@zukumi/model';
import { presenterNoteSchema } from '@zukumi/model/service';
import { onScopeDispose, readonly, shallowRef, watch, type Ref } from 'vue';
import { command, request } from '../api/request';
import { rememberPerson } from '../session/same-person';

const path = (board: Id, frame: Id): string =>
  `/api/boards/${board}/workshop/presenter-notes/${frame}`;

export async function loadNote(board: Id, frame: Id): Promise<string> {
  return (await request(presenterNoteSchema, path(board, frame))).text;
}

export function saveNote(board: Id, frame: Id, text: string): Promise<void> {
  return command(path(board, frame), { method: 'PUT', body: { text }, outlivesPage: true });
}

export interface NotePorts {
  load: (frame: Id) => Promise<string>;
  save: (frame: Id, text: string) => Promise<void>;
  /** Called for the first of several failures in a row. */
  failed: (error: unknown) => void;
}

const pauseMs = 800;
const retryMs = 5_000;

/** Own notes for a slide. They are saved while writing, and kept here until the server has them. */
export function usePresenterNote(
  frame: Readonly<Ref<Id | null>>,
  { load, save, failed }: NotePorts,
): {
  /** `null` while loading. */
  text: Readonly<Ref<string | null>>;
  write: (text: string) => void;
  saveNow: () => Promise<void>;
} {
  const text = shallowRef<string | null>(null);
  const isSamePerson = rememberPerson();
  let hasFailed = false;
  const tell = (error: unknown): void => {
    if (!hasFailed && isSamePerson()) failed(error);
    hasFailed = true;
  };
  const unsaved = useUnsaved(async (place, written) => {
    // The server would give the notes to whoever is signed in by then.
    if (!isSamePerson()) return;
    await save(place, written);
    hasFailed = false;
  }, tell);

  watch(
    frame,
    async (place) => {
      if (unsaved.isWaiting()) void unsaved.saveNow();
      text.value = place === null ? null : unsaved.get(place);
      if (place === null || text.value !== null) return;
      try {
        const loaded = await load(place);
        if (frame.value === place) text.value = loaded;
      } catch (error) {
        tell(error);
      }
    },
    { immediate: true },
  );

  return {
    text: readonly(text),
    write: (written) => {
      if (frame.value === null) return;
      text.value = written;
      unsaved.keep(frame.value, written);
    },
    saveNow: unsaved.saveNow,
  };
}

/** Keeps what has been written until it is saved: after a pause, or when the page is hidden. */
function useUnsaved(
  save: NotePorts['save'],
  tell: (error: unknown) => void,
): {
  isWaiting: () => boolean;
  get: (place: Id) => string | null;
  keep: (place: Id, written: string) => void;
  saveNow: () => Promise<void>;
} {
  const unsaved = new Map<Id, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function saveIn(milliseconds: number): void {
    clearTimeout(timer);
    timer = setTimeout(() => void saveNow(), milliseconds);
  }

  async function saveNow(): Promise<void> {
    clearTimeout(timer);
    for (const [place, written] of [...unsaved]) {
      try {
        await save(place, written);
        if (unsaved.get(place) === written) unsaved.delete(place);
      } catch (error) {
        tell(error);
        saveIn(retryMs);
        return;
      }
    }
  }

  /** Whoever closes or reloads the page also hides it. */
  function onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') void saveNow();
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  onScopeDispose(() => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    void saveNow();
  });
  return {
    isWaiting: () => unsaved.size > 0,
    get: (place) => unsaved.get(place) ?? null,
    keep: (place, written) => {
      unsaved.set(place, written);
      saveIn(pauseMs);
    },
    saveNow,
  };
}
