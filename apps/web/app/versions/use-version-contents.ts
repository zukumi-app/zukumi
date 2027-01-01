import type { BoardObject, DocumentView, Unreadable } from '@zukumi/model';
import { shallowRef, type ShallowRef } from 'vue';
import { useSight } from './use-sight';

interface Contents extends Unreadable {
  readonly objects: readonly BoardObject[];
}

export interface LoadedContents {
  /** Null until they are there. */
  readonly contents: Readonly<ShallowRef<Contents | null>>;
  readonly problem: ShallowRef<unknown>;
  readonly load: () => Promise<void>;
}

/** What an earlier state holds, asked for again as soon as something in it may be hidden. */
export function useVersionContents(
  ask: () => Promise<Contents>,
  /** The board as it is now. */
  view: () => DocumentView | null,
): LoadedContents {
  const contents = shallowRef<Contents | null>(null);
  const problem = shallowRef<unknown>(null);
  const { look } = useSight(view, () => void load());
  let attempts = 0;

  async function load(): Promise<void> {
    attempts += 1;
    const attempt = attempts;
    contents.value = null;
    problem.value = null;
    const see = look();
    try {
      const loaded = await ask();
      if (attempt !== attempts) return;
      contents.value = loaded;
      see(loaded.objects.map(({ id }) => id));
    } catch (error) {
      if (attempt === attempts) problem.value = error;
    }
  }

  void load();
  return { contents, problem, load };
}
