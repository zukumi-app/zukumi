import { shallowRef, watch } from 'vue';
import type { Id } from '@zukumi/model';
import { findBoard } from '../api/routes';
import { showNotice } from '../notice/notices';
import { currentMe } from '../session/session';
import { isCutOff } from './cut-off';

/** By then the page is there, and an open board has sent what was waiting for it. */
const pauseMs = 10_000;

/** Once for every person who signs in, removes what has been in this browser for too long. */
export function useExpiry(): void {
  const text = useText();
  const { currentRoute } = useRouter();

  async function expire(person: Id): Promise<void> {
    const { expireKeptWork } = await import('./kept-work');
    const boards = await expireKeptWork(person, Date.now());
    for (const board of boards) {
      // An open board offers its own.
      if (currentRoute.value.path === `/boards/${board}`) continue;
      const isWithinReach = await findBoard(board).then(
        () => true,
        () => false,
      );
      if (!isWithinReach) continue;
      if (currentMe.value?.person.id === person) offer(board);
      return;
    }
  }

  function offer(board: Id): void {
    showNotice({
      text: text('waiting.long'),
      stays: true,
      action: { label: text('waiting.open'), run: () => void navigateTo(`/boards/${board}`) },
    });
  }

  watch(
    () => currentMe.value?.person.id,
    (person, _before, onCleanup) => {
      if (person === undefined) return;
      const hasRested = shallowRef(false);
      const timer = setTimeout(() => {
        hasRested.value = true;
      }, pauseMs);
      // Some browsers do not ask for a file again that was missing once.
      const stop = watch(
        () => hasRested.value && !isCutOff.value,
        () => {
          stop();
          // Without storage the next start tries again.
          expire(person).catch(() => undefined);
        },
      );
      onCleanup(() => {
        clearTimeout(timer);
        stop();
      });
    },
    { immediate: true },
  );
}
