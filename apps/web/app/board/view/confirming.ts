import { can, type Id, type Operation, type Rect, type RejectReason } from '@zukumi/model';
import { announce, ChangeBundle } from '~/announce/announcer';
import { describeChange } from '~/announce/describe-change';
import { showNotice } from '~/notice/notices';
import { rejectionReason } from '~/saving/rejection-reason';
import { OwnInput } from '~/follow/own-input';
import { currentMe } from '~/session/session';
import type { AddedChange } from '~/board/view/types';
import type { BoardCore } from './core';

export interface BoardConfirmingPart {
  readonly confirmChange: (operations: readonly Operation[], connectorsAlong?: number) => void;
  readonly bundle: ChangeBundle;
}

/** Tells people what has changed. */
export function useBoardConfirming(core: BoardCore): BoardConfirmingPart {
  const { text } = core.tellers;
  const bundle = new ChangeBundle((count) => {
    if (currentMe.value?.preferences.announceOthers === true)
      announce(text('done.others', { count }));
  });

  function confirmChange(operations: readonly Operation[], connectorsAlong?: number): void {
    const view = core.desk?.session?.view;
    if (core.desk === null || view === undefined) return;
    const boundsOf = (id: Id): Rect | null => core.desk?.engine.bounds(id) ?? null;
    const change = describeChange(operations, view, boundsOf, connectorsAlong);
    if (change.type === 'added') announceAdded(change);
    else if (change.type === 'several_added') {
      announce(text('done.severalAdded', { count: change.count }));
    } else if (change.type === 'deleted') {
      core.undoing.undoOffer.show(text('done.deleted', { count: change.count }));
    } else if (change.type === 'deleted_with_connectors') {
      const { count, lines } = change;
      core.undoing.undoOffer.show(text('done.deletedWithConnectors', { count, lines }));
    } else announce(text(`done.${change.type}`, { count: change.count }));
  }

  function announceAdded({ kind: name, neighbour }: AddedChange): void {
    const kind = text(`kind.${name}`);
    announce(
      neighbour === null
        ? text('done.added', { kind })
        : text('done.addedNextTo', { kind, text: neighbour }),
    );
  }

  return { confirmChange, bundle };
}

export interface BoardActingPart {
  readonly isBusy: () => boolean;
  readonly isActing: () => boolean;
  readonly explainRejection: (reason: RejectReason) => void;
  readonly changeStart: (what: 'set' | 'remove') => void;
  readonly ownInput: OwnInput;
  readonly startState: ComputedRef<'set' | 'unset' | null>;
}

/** Whether the person is busy, and where the board begins. */
export function useBoardActing(core: BoardCore): BoardActingPart {
  const { props, emit } = core;

  function isBusy(): boolean {
    return (
      core.writing.writing.object.value !== null ||
      (core.state.engineState.value?.gesture ?? 'none') !== 'none'
    );
  }

  const ownInput = new OwnInput();

  function isActing(): boolean {
    return ownInput.isActing({
      isWriting: core.writing.writing.object.value !== null,
      isDragging: (core.state.engineState.value?.gesture ?? 'none') !== 'none',
    });
  }

  function explainRejection(reason: RejectReason): void {
    showNotice({ text: core.tellers.text(rejectionReason(reason)) });
  }

  const startState = computed(() => {
    if (!can(core.state.sessionState.value?.right ?? props.board.right, 'change_settings'))
      return null;
    return props.board.startView === null ? 'unset' : 'set';
  });

  /** Everybody who comes for the first time begins there. */
  function changeStart(what: 'set' | 'remove'): void {
    const before = props.board.startView;
    const view = what === 'set' ? (core.state.engineState.value?.goal ?? null) : null;
    emit('start', view);
    showNotice({
      text: core.tellers.text(view === null ? 'done.startRemoved' : 'done.startSet'),
      action: {
        label: core.tellers.text('common.undo'),
        run: () => {
          emit('start', before);
        },
      },
    });
  }

  return { isBusy, isActing, explainRejection, changeStart, ownInput, startState };
}
