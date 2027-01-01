import type { Id, Rect, Aside } from '@zukumi/model';
import type { BoardDetails, ThreadAnchor } from '@zukumi/model/service';
import { shortTextOr } from '~/announce/describe-change';
import { framesInOrder } from '~/frames/frame-order';
import { viewOfRect } from '~/rounds/visible-rect';
import type { BoardLookups, BoardShown } from '~/board/view/types';
import { untilLoaded } from '~/loading/retry';
import type { BoardCore } from './core';

export interface BoardHandlePart {
  readonly handle: BoardShown;
}

/** What the page can ask of the board. */
export function useBoardHandle(core: BoardCore): BoardHandlePart {
  const loadAhead = untilLoaded(() => import('./notes-ahead'), core.contents.askAgain);
  const handle: BoardShown = {
    notesAhead: async () => (await loadAhead()).notesAhead(core),
    reveal: core.comments.reveal,
    placing: () => core.figures.placing.value,
    assignable: () => core.assigning.assignable.value,
    counts: () => core.assigning.counts.value,
    hold: core.holding.hold,
    assign: core.holding.assign,
    release: core.holding.release,
    place: (person, frame) => {
      core.figures.whenPlacing((placing) => {
        placing.place(person, frame);
      });
    },
    loadPeople: core.naming.loadNamedPeople,
    placeFor: (anchor: ThreadAnchor): ThreadAnchor => {
      const isGone =
        anchor.type === 'object' && (core.desk?.engine.bounds(anchor.object) ?? null) === null;
      return isGone
        ? { type: 'point', at: core.state.engineState.value?.goal.center ?? { x: 0, y: 0 } }
        : anchor;
    },
    bringBack: core.returning.bringBack,
    /** Undo and redo reach what the server has done for the person, too. */
    record: (aside: Aside) => {
      core.desk?.session?.perform({ operations: [], aside });
    },
    insertFromFile: core.files.insertFromFile,
    allObjects: core.files.allObjects,
    changeStart: core.acting.changeStart,
    searchCommands: () => {
      core.state.isPaletteOpen.value = true;
    },
    view: () => core.state.engineState.value?.goal ?? null,
    show: (view: BoardDetails['view']) => {
      if (view !== null) core.desk?.engine.camera.glideTo(view);
    },
    summon: (view: BoardDetails['view']) => {
      if (view !== null) core.desk?.session?.summon(view);
    },
  };

  return { handle };
}

export interface BoardLookupsPart {
  readonly lookups: BoardLookups;
}

/** What the page can look up on the board. */
export function useBoardLookups(core: BoardCore): BoardLookupsPart {
  const loadSorting = untilLoaded(() => import('./sorting'), core.contents.askAgain);
  const lookups: BoardLookups = {
    frames: () => {
      toValue(core.state.revision);
      return framesInOrder(core.files.allObjects()).map((frame) => ({
        id: frame.id,
        name: shortTextOr(frame, core.tellers.text('kind.frame')),
      }));
    },
    nameOf: (id: Id) => {
      const object = core.desk?.session?.view.get(id);
      return object === undefined
        ? null
        : shortTextOr(object, core.tellers.text('board.describe.empty'));
    },
    objectOf: (id: Id) => {
      toValue(core.state.revision);
      return core.desk?.session?.view.get(id) ?? core.state.hiddenParts.value?.objectOf(id);
    },
    askToHide: (id: Id) => core.state.hiddenParts.value?.ask(id),
    showObject: (object: Id) => {
      core.returning.showObjects([object]);
    },
    removeObject: (id: Id) => {
      const object = core.desk?.session?.view.get(id);
      if (object === undefined) return;
      core.desk?.engine.select([id]);
      core.removing.remove([object]);
    },
    areaOf: (object: Id) => core.desk?.engine.bounds(object) ?? null,
    showArea: (area: Rect) => {
      core.desk?.engine.camera.glideTo(viewOfRect(area, core.elements.canvasSize.value));
    },
    isBusy: core.acting.isBusy,
    isActing: core.acting.isActing,
    toggleSearch: core.searchPanel.toggleSearch,
    sortRound: (area) => {
      void loadSorting().then(({ roundSorting }) => {
        roundSorting(core)(area);
      });
    },
    startPlaces: core.files.placesForRound,
  };

  return { lookups };
}
