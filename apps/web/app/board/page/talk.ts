import type { Report, ThreadAnchor } from '@zukumi/model/service';
import { announce } from '~/announce/announcer';
import type { BoardComments } from '~/comments/board-comments';
import { useLaterComments } from '~/comments/later-comments';
import { useReports } from '~/reports/use-reports';
import type { PageCore } from './core';

export interface PageTalkPart {
  readonly whenThere: (act: (code: BoardComments) => void) => void;
  readonly beginComment: (place: ThreadAnchor) => void;
  readonly comments: Readonly<ShallowRef<BoardComments | null>>;
  readonly reportedComment: ShallowRef<Report | null>;
  readonly reports: ReturnType<typeof useReports>;
  readonly unread: ComputedRef<number>;
  readonly openReports: ComputedRef<number | null>;
}

/** Comments and reports. */
export function usePageTalk(core: PageCore): PageTalkPart {
  const { comments, whenThere, begin } = useLaterComments(core.base.id, {
    session: core.opened.session,
    right: core.access.right,
    handle: core.view.boardView,
    isIncognito: core.workshop.isIncognito,
  });
  const unread = computed(() => comments.value?.unread.value ?? 0);
  const reports = useReports(
    core.base.id,
    computed(() => core.workshop.powers.value.mayModerate),
    {
      objectOf: (object) => core.view.boardView.value?.objectOf(object),
      threadOf: (thread) => comments.value?.threads.value?.get(thread),
    },
  );
  const openReports = computed(
    () => reports.open.value?.length ?? (reports.problem.value === null ? 0 : null),
  );

  watch(openReports, (count, before) => {
    if ((count ?? 0) > (before ?? 0))
      announce(core.base.text('reports.open', { count: count ?? 0 }));
  });

  /** The comment the person is about to report. */
  const reportedComment = shallowRef<Report | null>(null);

  return {
    whenThere,
    beginComment: begin,
    comments,
    reportedComment,
    reports,
    unread,
    openReports,
  };
}
