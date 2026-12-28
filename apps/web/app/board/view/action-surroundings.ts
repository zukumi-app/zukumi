import { isGuest, type Id } from '@zukumi/model';
import { isOffered } from '~/insert/building-blocks';
import { showNotice } from '~/notice/notices';
import { isHiding } from '~/rounds/use-open-objects';
import type { ActionSurroundings } from '~/selection/action-surroundings';
import { currentMe } from '~/session/session';
import { offeredHiding } from '~/withheld/offered-hiding';
import type { BoardCore } from './core';

type Rights = Pick<ActionSurroundings, 'keepsInfo' | 'mayClear' | 'hiding' | 'own' | 'isAssigning'>;
type Panels = Pick<
  ActionSurroundings,
  | 'showGrid'
  | 'showMeasures'
  | 'report'
  | 'showInfo'
  | 'askToClear'
  | 'askToHide'
  | 'askWhoTakesCare'
  | 'clipboardRefused'
>;

/** What the person may do, as far as the actions ask for it. */
function rightsOn(core: BoardCore): Rights {
  const { props } = core;
  return {
    keepsInfo: computed(() => {
      const role = currentMe.value?.role;
      const mayKnow = role !== undefined && !isGuest(role) && !props.board.isVisit;
      return props.board.recordsChanges && props.incognito === null && mayKnow;
    }),
    mayClear: computed(() => props.round === null && !props.board.isVisit),
    hiding: computed(() =>
      offeredHiding(core.objects.selected.value, {
        mayHide: props.mayHide,
        own: core.state.ownHidden.value,
      }),
    ),
    own: computed(() => (props.incognito === null ? core.pads.ownId.value : null)),
    isAssigning: computed(() => core.naming.assigningState.value === 'on'),
  };
}

/** What the actions open on the board. */
function panelsOf(core: BoardCore): Panels {
  return {
    showGrid: core.movable.grid.start,
    showMeasures: () => {
      core.state.measuringAt.value = core.state.menu.value ?? core.focused.menuPlace();
    },
    report: (object: Id) => {
      core.state.reported.value = object;
    },
    showInfo: (object: Id) => {
      core.state.informing.value = {
        at: core.state.menu.value ?? core.focused.menuPlace(),
        object,
      };
    },
    askToClear: (objects: readonly Id[]) => {
      core.writing.writing.end();
      core.movable.clearing.value = objects;
    },
    askToHide: (object: Id) => core.state.hiddenParts.value?.ask(object),
    askWhoTakesCare: () => {
      core.holding.askWhoTakesCare(core.state.menu.value ?? core.focused.menuPlace());
    },
    clipboardRefused: () => {
      showNotice({ text: core.tellers.text('selection.clipboardRefused') });
    },
  };
}

/** What the actions for objects need of the open board. */
export function actionsOn(core: BoardCore): ActionSurroundings {
  const { props } = core;
  return {
    ...rightsOn(core),
    ...panelsOf(core),
    desk: () => core.desk,
    host: core.elements.host,
    engineState: core.state.engineState,
    selected: core.objects.selected,
    mayEdit: core.phase.mayEdit,
    mayProtect: core.habits.mayProtect,
    board: props.board.id,
    bringPictures: core.contents.pictures.bring,
    placeToPaste: core.actionParts.pointerPlace.current,
    copyLink: (object) => void core.links.copyLink(object),
    isHidden: core.objects.isHidden,
    hidesNotes: () => isHiding(props.round),
    remove: () => {
      core.removing.remove();
    },
    pasteText: core.inserting.inserting.paste,
    pasteFiles: (files, at) => {
      if (!isOffered('image')) return false;
      void core.contents.pictures.add(files, at);
      return true;
    },
    askAgain: core.contents.askAgain,
  };
}
