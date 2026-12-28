import type { Badge } from '@zukumi/engine';
import type { Id } from '@zukumi/model';
import { reactionEmojis, type NoteReactions, type ReactionEmoji } from '@zukumi/model/service';
import { computed, shallowRef, type ComputedRef, type Ref } from 'vue';
import { failureCode } from '../api/request';
import { reactionSigns } from './reaction-signs';
import * as routes from './routes';

interface Reactions {
  byNote: Readonly<Ref<ReadonlyMap<Id, NoteReactions>>>;
  badges: ComputedRef<Badge[]>;
  /** Somebody has reacted, or this browser may have missed it. */
  refresh: () => Promise<void>;
  /** The same reaction again takes it back. */
  toggle: (note: Id, emoji: ReactionEmoji) => Promise<void>;
}

/** Reactions to the notes of a board. Everybody sees the numbers, names only on request. */
export function useReactions(board: Id, failed: (error: unknown) => void): Reactions {
  const byNote = shallowRef<ReadonlyMap<Id, NoteReactions>>(new Map());
  /** One request after the other for each note, so that the last choice counts. */
  const last = new Map<Id, Promise<unknown>>();
  let isLoading = false;
  let isOutdated = false;

  /** Many people react at once, so what arrives while loading counts as one more change. */
  async function refresh(): Promise<void> {
    isOutdated = true;
    if (isLoading) return;
    isLoading = true;
    try {
      while (isOutdated) {
        isOutdated = false;
        const notes = await routes.loadReactions(board);
        byNote.value = new Map(notes.map((note) => [note.object, note]));
      }
    } catch (error) {
      failed(error);
    } finally {
      isLoading = false;
    }
  }

  function show(note: NoteReactions): void {
    byNote.value = new Map([...byNote.value, [note.object, note]]);
  }

  async function toggle(note: Id, emoji: ReactionEmoji): Promise<void> {
    const before = byNote.value.get(note) ?? { object: note, counts: {}, own: null };
    const own = before.own === emoji ? null : emoji;
    show(withOwn(before, own));
    const turn = (last.get(note) ?? Promise.resolve()).then(() => routes.react(board, note, own));
    // Whoever has asked gets the error, the next request does not care.
    const settled = turn.catch(() => undefined);
    last.set(note, settled);
    try {
      show(await turn);
    } catch (error) {
      show(before);
      // The note is gone, and its reactions with it.
      if (failureCode(error) !== 'not_found') failed(error);
    } finally {
      if (last.get(note) === settled) last.delete(note);
    }
  }

  return {
    byNote,
    badges: computed(() => [...byNote.value.values()].flatMap(badgesOf)),
    refresh,
    toggle,
  };
}

/** The numbers as they are once the server has taken the reaction. */
export function withOwn(note: NoteReactions, own: ReactionEmoji | null): NoteReactions {
  const counts = Object.fromEntries(
    reactionEmojis
      .map((emoji): [ReactionEmoji, number] => [
        emoji,
        (note.counts[emoji] ?? 0) - Number(note.own === emoji) + Number(own === emoji),
      ])
      .filter(([, count]) => count > 0),
  );
  return { ...note, counts, own };
}

function badgesOf({ object, counts, own }: NoteReactions): Badge[] {
  return reactionEmojis.flatMap((emoji) => {
    const count = counts[emoji];
    if (count === undefined) return [];
    const text = `${reactionSigns[emoji]} ${String(count)}`;
    return [{ object, corner: 'left', text, isStrong: own === emoji }];
  });
}
