import type { Id } from '@zukumi/model';
import type { Thread } from '@zukumi/model/service';
import { failureCode, type FailureCode } from '~/api/request';
import { useChoices } from '~/api/use-choices';
import { showNotice } from '~/notice/notices';
import { useWorkshopProblemText } from '~/workshop/use-attempt';
import { withChosen } from './thread-list';
import type { Comments } from './use-comments';

export type Explanations = Partial<Record<FailureCode, string>>;

/** What failures mean for comments. The board may be gone, or only the comment. */
export function useExplanations(): (gone?: string) => Explanations {
  const text = useText();
  return (gone = text('comments.gone')) => ({
    not_found: gone,
    invalid_request: text('comments.notReachable'),
    quota_exceeded: text('comments.full'),
    round_running: text('comments.paused'),
  });
}

interface Removal {
  readonly thread: Id;
  readonly isRemoved: boolean;
}

export interface ChosenThreads {
  /** Shows what the person has just resolved or deleted before the server has answered. */
  readonly threads: Readonly<Ref<ReadonlyMap<Id, Thread> | null>>;
  /** Both answer whether it worked. */
  resolve: (thread: Id, isResolved: boolean) => Promise<boolean>;
  remove: (comment: Id, removal: Removal) => Promise<boolean>;
}

export function useChosenThreads(comments: Comments): ChosenThreads {
  const explain = useWorkshopProblemText();
  const explanations = useExplanations();
  const refused = (error: unknown): void => {
    showNotice({ text: explanations()[failureCode(error)] ?? explain(error) });
  };
  const resolving = useChoices<boolean>(comments.resolve, refused);
  const removing = useChoices<Removal>(
    (comment, { thread, isRemoved }) =>
      isRemoved ? comments.remove(thread, comment) : comments.restore(thread, comment),
    refused,
  );
  return {
    threads: computed(() => {
      const { value } = comments.threads;
      return value === null
        ? null
        : withChosen(value, {
            isResolved: resolving.waiting,
            isRemoved: (comment) => removing.waiting(comment)?.isRemoved === true,
          });
    }),
    resolve: resolving.choose,
    remove: removing.choose,
  };
}
