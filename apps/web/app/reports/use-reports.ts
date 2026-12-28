import type { BoardObject, Id } from '@zukumi/model';
import type { BoardReports, Thread } from '@zukumi/model/service';
import { computed, shallowRef, watch, type ComputedRef, type Ref } from 'vue';
import { failureCode } from '../api/request';
import { writtenIn, type WrittenComment } from '../comments/threads';
import { loadReports, resolveReport } from './routes';

export type OpenReport = { readonly id: Id } & (
  | {
      readonly type: 'object';
      readonly object: BoardObject;
      /** Taken out of sight for others, but not deleted. */
      readonly isHidden: boolean;
    }
  | { readonly type: 'comment'; readonly thread: Thread; readonly comment: WrittenComment }
);

/** Where the reported things are found. Whatever is missing there is gone. */
export interface Reportable {
  readonly objectOf: (object: Id) => BoardObject | undefined;
  readonly threadOf: (thread: Id) => Thread | undefined;
}

export interface Reports {
  /** `null` until loaded. Without anything that is gone, because it needs nobody any more. */
  readonly open: ComputedRef<readonly OpenReport[] | null>;
  /** Why the latest attempt to load them failed. */
  readonly problem: Readonly<Ref<unknown>>;
  readonly load: () => Promise<void>;
  readonly resolve: (report: Id) => Promise<void>;
}

/** Nothing, if it is gone. */
function find(
  report: BoardReports['reports'][number],
  { objectOf, threadOf }: Reportable,
): OpenReport[] {
  const { id } = report;
  if ('object' in report) {
    const object = objectOf(report.object);
    const isHidden = report.isHidden ?? false;
    return object === undefined ? [] : [{ id, type: 'object', object, isHidden }];
  }
  const thread = threadOf(report.thread);
  if (thread === undefined) return [];
  return writtenIn(thread)
    .filter((comment) => comment.id === report.comment)
    .map((comment) => ({ id, type: 'comment', thread, comment }));
}

/** What people have reported, for whoever may moderate. Nobody learns who has reported it. */
export function useReports(
  board: Id,
  mayModerate: Readonly<Ref<boolean>>,
  reportable: Reportable,
): Reports {
  const reports = shallowRef<BoardReports['reports'] | null>(null);
  const problem = shallowRef<unknown>(null);
  let latest = 0;

  async function load(): Promise<void> {
    if (!mayModerate.value) return;
    latest += 1;
    const turn = latest;
    try {
      const loaded = await loadReports(board);
      if (turn !== latest) return;
      reports.value = loaded;
      problem.value = null;
    } catch (error) {
      if (turn === latest) problem.value = error;
    }
  }

  async function resolve(report: Id): Promise<void> {
    try {
      await resolveReport(board, report);
    } catch (error) {
      // Somebody else was faster.
      if (failureCode(error) !== 'not_found') throw error;
    }
    reports.value = reports.value?.filter(({ id }) => id !== report) ?? null;
  }

  watch(
    mayModerate,
    (isAllowed) => {
      if (isAllowed) {
        void load();
        return;
      }
      latest += 1;
      reports.value = null;
      problem.value = null;
    },
    { immediate: true },
  );

  return {
    open: computed(() => reports.value?.flatMap((report) => find(report, reportable)) ?? null),
    problem,
    load,
    resolve,
  };
}
