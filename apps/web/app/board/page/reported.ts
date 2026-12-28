import { can, type Id, type Right } from '@zukumi/model';
import type { OpenReport } from '~/reports/use-reports';
import { isFixed } from '~/selection/fixed';
import { currentMe } from '~/session/session';
import type { PageCore } from './core';

export interface PageReportedPart {
  readonly openFromList: (thread: Id) => void;
  readonly mayRemoveReported: (report: OpenReport) => boolean;
  readonly showReported: (report: OpenReport) => void;
  readonly removeReported: (report: OpenReport) => void;
}

/** Whether somebody with this right may remove what was reported. Own comments always. */
export function mayRemove(report: OpenReport, right: Right, own: Id | undefined): boolean {
  return report.type === 'object'
    ? !report.isHidden && !isFixed(report.object, can(right, 'protect'))
    : can(right, 'delete_comments') || report.comment.author === own;
}

/** Leads from the lists to the board. */
export function usePageReported(core: PageCore): PageReportedPart {
  /** On a narrow page the list would hide the place it leads to. */
  function makeRoom(): void {
    if (matchMedia('(width < 820px)').matches) core.panels.panel.value = null;
  }

  function openFromList(thread: Id): void {
    makeRoom();
    core.talk.whenThere((commented) => {
      commented.open(thread);
    });
  }

  function showReported(report: OpenReport): void {
    makeRoom();
    if (report.type === 'object') core.view.boardView.value?.showObject(report.object.id);
    else core.talk.comments.value?.open(report.thread.id);
  }

  const mayRemoveReported = (report: OpenReport): boolean =>
    mayRemove(report, core.access.right.value, currentMe.value?.person.id);

  function removeReported(report: OpenReport): void {
    if (report.type === 'object') core.view.boardView.value?.removeObject(report.object.id);
    else void core.talk.comments.value?.remove(report.comment.id, report.thread.id);
  }

  return { openFromList, mayRemoveReported, showReported, removeReported };
}
