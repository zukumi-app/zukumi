import { languages } from '@zukumi/model';
import type { PlaceChoice } from '@zukumi/model/service';
import { createBoard } from '~/api/routes';
import { sayWhile } from '~/notice/in-background';
import { showNotice } from '~/notice/notices';
import { placeKey } from '~/teams/place-choices';

/** Creates a board where the person is right now and opens it. */
export function useNewBoard(): {
  isCreating: Readonly<Ref<boolean>>;
  /** Without a place the board is personal. */
  create: (place?: PlaceChoice) => Promise<void>;
} {
  const { locale } = useI18n();
  const text = useText();
  const problemText = useProblemText();
  const isCreating = shallowRef(false);
  /** Of the attempts that have not worked, by place, so that the next one there finds their board. */
  const keys = new Map<string, string>();

  return {
    isCreating,
    create: async (place) => {
      if (isCreating.value) return;
      isCreating.value = true;
      try {
        const where = placeKey(place ?? { type: 'personal' });
        const key = keys.get(where) ?? crypto.randomUUID();
        keys.set(where, key);
        const language = languages.find((offered) => offered === locale.value) ?? 'en';
        const board = {
          name: text('board.untitled'),
          language,
          ...(place !== undefined && { place }),
        };
        await sayWhile(text('overview.creating'), async () => {
          const { id } = await createBoard(board, key);
          keys.delete(where);
          await navigateTo(`/boards/${id}`);
        });
      } catch (error) {
        showNotice({ text: problemText(error) });
      } finally {
        isCreating.value = false;
      }
    },
  };
}
