import type { Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';
import { useAttempt } from '../workshop/use-attempt';
import { removeGuest } from './routes';

/** Ends the access of a guest who is on the board, for everybody who may moderate. */
export function useGuestRemoval(board: Id): {
  /** The last one, to say what follows. */
  removed: Readonly<Ref<PersonRef | null>>;
  isBusy: Readonly<Ref<boolean>>;
  remove: (guest: PersonRef) => Promise<boolean>;
} {
  const { attempt, isBusy } = useAttempt();
  const removed = shallowRef<PersonRef | null>(null);
  return {
    removed,
    isBusy,
    remove: (guest) => {
      removed.value = null;
      return attempt(async () => {
        await removeGuest(board, guest.id);
        removed.value = guest;
      });
    },
  };
}
