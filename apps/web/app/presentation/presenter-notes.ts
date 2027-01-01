import type { Id } from '@zukumi/model';
import { presenterNoteSchema } from '@zukumi/model/service';
import { onScopeDispose, readonly, shallowRef, watch, type Ref } from 'vue';
import { command, request } from '../api/request';
import type { Slide } from './slides';
import { retryMs, tellOnce, unsavedNotes, type SavingPorts } from './unsaved-notes';

const path = (board: Id, frame: Id): string =>
  `/api/boards/${board}/workshop/presenter-notes/${frame}`;

export async function loadNote(board: Id, frame: Id): Promise<string> {
  return (await request(presenterNoteSchema, path(board, frame))).text;
}

export function saveNote(board: Id, frame: Id, text: string): Promise<void> {
  return command(path(board, frame), { method: 'PUT', body: { text }, outlivesPage: true });
}

export interface NotePorts extends SavingPorts {
  load: (frame: Id) => Promise<string>;
}

export interface PresenterNote {
  /** `null` while loading. */
  text: Readonly<Ref<string | null>>;
  write: (text: string) => void;
  saveNow: () => Promise<void>;
  /** Unsaved notes for slides that are gone, to copy from. */
  leftOver: (slides: readonly Slide[]) => string[];
}

/** Own notes for a slide. They are saved while writing, and kept here until the server has them. */
export function usePresenterNote(
  board: Id,
  frame: Readonly<Ref<Id | null>>,
  { load, ...saving }: NotePorts,
): PresenterNote {
  const text = shallowRef<string | null>(null);
  const unsaved = unsavedNotes(board, saving);
  const failures = tellOnce(saving.failed);
  let turn = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  /** Tries again until it has worked, because nobody can write before. */
  async function fill(place: Id, own: number): Promise<void> {
    try {
      const loaded = await load(place);
      failures.worked();
      // Also after coming back to the same slide, where somebody may be writing by now.
      if (own === turn) text.value = loaded;
    } catch (error) {
      if (own !== turn) return;
      failures.tell(error);
      retry = setTimeout(() => void fill(place, own), retryMs);
    }
  }

  watch(
    frame,
    (place) => {
      turn += 1;
      clearTimeout(retry);
      if (unsaved.isWaiting()) void unsaved.saveNow();
      text.value = place === null ? null : unsaved.get(place);
      if (place !== null && text.value === null) void fill(place, turn);
    },
    { immediate: true },
  );
  onScopeDispose(() => {
    turn += 1;
    clearTimeout(retry);
    void unsaved.saveNow();
  });

  return {
    text: readonly(text),
    write: (written) => {
      if (frame.value === null) return;
      text.value = written;
      unsaved.keep(frame.value, written);
    },
    saveNow: unsaved.saveNow,
    leftOver: unsaved.leftOver,
  };
}
