import type { DocumentView } from '@zukumi/model';
import type { DeletedStep, Page } from '@zukumi/model/service';
import { usePages, type Pages } from './use-pages';
import { useSight } from './use-sight';

/**
 * What was deleted, asked for again as soon as anything on the board is hidden or gone. It may have
 * been attached to that.
 */
export function useDeletedSteps<Steps extends Page<DeletedStep>>(
  load: (cursor: string | null) => Promise<Steps>,
  /** The board as it is now. */
  view: () => DocumentView | null,
): Pages<DeletedStep> {
  const { look } = useSight(view, () => void pages.startOver());
  const pages = usePages(
    async (cursor) => {
      const see = look();
      const page = await load(cursor);
      // The copies do not tell what they were attached to.
      see();
      return page;
    },
    ({ seq }: DeletedStep) => seq,
  );
  return pages;
}
