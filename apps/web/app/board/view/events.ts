import type { Id } from '@zukumi/model';
import type { WorkshopMessage } from '~/connection/session-contract';
import { untilLoaded } from '~/loading/retry';
import { showNotice } from '~/notice/notices';
import type { ChangeEvents, OthersEvents, PersonEvents, TextEvents } from '~/board/view/types';
import type { BoardCore } from './core';

export interface BoardChangeEventsPart {
  readonly changeEvents: () => ChangeEvents;
}

/** What the page does when the person changes something. */
export function useBoardChangeEvents(core: BoardCore): BoardChangeEventsPart {
  const { emit } = core;

  function changeEvents(): ChangeEvents {
    return {
      engineChanged: (state) => {
        if (state.gesture !== 'none') {
          core.hasDraggedWithSpace = true;
          // The key was held for this, and does not choose a tool as well.
          core.keys.releaseKey.cancel();
        }
        core.state.engineState.value = state;
      },
      sessionChanged: (state) => {
        core.state.sessionState.value = state;
        core.state.revision.value += 1;
        emit('session', state);
      },
      stepped: () => {
        core.undoing.undoOffer.withdraw();
      },
      committed: core.confirming.confirmChange,
      kept: (objects) => {
        showNotice({ text: core.tellers.text('done.kept', { count: objects.length }) });
      },
      mayDelete: core.removing.mayDelete,
      nothingBeyond: (axis) => {
        showNotice({ text: core.tellers.text(`room.nothing.${axis}`) });
      },
      duplicate: (ids, by) => {
        const view = core.desk?.session?.view;
        core.actions.objectActions.duplicate(
          ids.flatMap((id) => view?.get(id) ?? []),
          by,
        );
      },
      boardChanged: () => {
        emit('changed');
      },
    };
  }

  return { changeEvents };
}

export interface BoardTextEventsPart {
  readonly textEvents: () => TextEvents;
  readonly personEvents: () => PersonEvents;
}

/** What the page does for texts and for people in charge. */
export function useBoardTextEvents(core: BoardCore): BoardTextEventsPart {
  const { emit } = core;
  const { writing } = core.writing;

  function textEvents(): TextEvents {
    return {
      changed: (ids) => {
        writing.changed(ids);
        core.readings.follow(ids);
        core.authorship.authors.notice(ids);
        core.contents.pictures.changed(ids);
      },
      revertText: writing.revertText,
      write: writing.write,
      stopWriting: writing.end,
      check: writing.check,
    };
  }

  function personEvents(): PersonEvents {
    return {
      chooseAssignee: ({ object, at }) => {
        writing.end();
        core.state.assigning.value = { at, objects: [object] };
      },
      takeAssignee: core.holding.takeOff,
      give: (person, object) => {
        core.holding.assign(person, [object]);
      },
      pick: (object) => core.figures.placing.value?.giveToHeld(object),
      linkBroken: () => {
        showNotice({ text: core.tellers.text('link.gone') });
      },
      menu: core.menus.openMenu,
      offerTarget: core.connecting.connecting.show,
      comment: (anchor) => {
        emit('comment', anchor);
      },
      pin: (pin) => {
        emit('pin', pin);
      },
    };
  }

  return { textEvents, personEvents };
}

export interface BoardArrivalsPart {
  readonly receiveMessage: (message: WorkshopMessage) => void;
  readonly letGoOfUnnamed: (notes: ReadonlySet<Id>) => void;
}

/** What arrives from the server. */
export function useBoardArrivals(core: BoardCore): BoardArrivalsPart {
  const { emit } = core;

  function receiveMessage(message: WorkshopMessage): void {
    // A new connection may have missed some, and a new name of the board.
    if (message.type === 'connected' || message.type === 'reactions_changed') {
      void core.arranging.reactions.refresh();
    }
    if (message.type === 'connected' || message.type === 'withheld_changed')
      core.state.hidingTurn.value += 1;
    if (message.type === 'connected') emit('changed');
    emit('workshop', message);
  }

  function letGoOfUnnamed(notes: ReadonlySet<Id>): void {
    const inWork = core.writing.writing.object.value;
    if (inWork !== null && notes.has(inWork)) core.writing.writing.end();
    const selection = core.state.engineState.value?.selection ?? [];
    core.desk?.engine.select(selection.filter((id) => !notes.has(id)));
  }

  return { receiveMessage, letGoOfUnnamed };
}

export interface BoardOthersEventsPart {
  readonly othersEvents: () => OthersEvents;
}

/** What the page does when others change something. */
export function useBoardOthersEvents(core: BoardCore): BoardOthersEventsPart {
  const { emit } = core;
  const loadRevealing = untilLoaded(() => import('./revealing'), core.contents.askAgain);

  function othersEvents(): OthersEvents {
    return {
      workshopMessage: core.arrivals.receiveMessage,
      talkMessage: (message) => {
        emit('talk', message);
      },
      rejected: core.acting.explainRejection,
      pictureMissing: (picture) => {
        void core.connection.sendPictureAgain(picture);
      },
      hidden: (count) => {
        showNotice({ text: core.tellers.text('rounds.overtaken', { count }) });
      },
      addedOpenly: core.phase.openObjects.added,
      unnamed: core.arrivals.letGoOfUnnamed,
      revealed: (changed) => {
        void loadRevealing().then(({ roundRevealing }) => {
          roundRevealing(core)(changed);
        });
      },
      placed: (notes) => {
        const last = [...notes].at(-1);
        if (last !== undefined) core.desk?.engine.camera.ensureVisible(last);
      },
      storageFailed: () => {
        core.state.isStorageLost.value = true;
        showNotice({ text: core.tellers.text('saving.storage') });
      },
      othersChanged: (count) => {
        core.state.revision.value += 1;
        core.confirming.bundle.add(count);
      },
    };
  }

  return { othersEvents };
}
