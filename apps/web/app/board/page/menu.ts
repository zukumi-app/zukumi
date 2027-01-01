import type { MoreAction } from '~/board/more-action';
import type { PanelAction, MenuAction } from './types';
import type { PageCore } from './core';

export interface PageMenuPart {
  readonly act: (action: MoreAction) => void;
}

/** The menu of the board. */
export function usePageMenu(core: PageCore): PageMenuPart {
  function act(action: MoreAction): void {
    if (isPanelAction(action)) core.panels.togglePanel(action);
    else if (action === 'details' || action === 'duplicate' || action === 'move') {
      core.dialogs.boardDialog.value = action;
    } else core.menuActions.menuActions[action]();
  }

  function isPanelAction(action: MoreAction): action is PanelAction {
    return ['comments', 'deleted', 'events', 'people', 'versions'].includes(action);
  }

  return { act };
}

export interface PageMenuActionsPart {
  readonly menuActions: Readonly<Record<MenuAction, () => void>>;
}

/** What the menu of the board opens. */
export function usePageMenuActions(core: PageCore): PageMenuActionsPart {
  const menuActions = {
    commands: () => {
      core.view.boardView.value?.searchCommands();
    },
    export: () => {
      core.opened.exporting.value = 'save';
    },
    favorite: () => {
      void core.favorite.switchFavorite();
    },
    file: () => {
      core.dialogs.isFileOpen.value = true;
    },
    help: () => {
      core.opened.isHelpOpen.value = true;
    },
    no_start: () => {
      core.view.boardView.value?.changeStart('remove');
    },
    outline: () => {
      core.panels.isOutlineOpen.value = !core.panels.isOutlineOpen.value;
    },
    print: () => {
      core.opened.exporting.value = 'print';
    },
    search: () => {
      core.panels.toggleSearch();
    },
    settings: () => {
      core.opened.areSettingsOpen.value = true;
    },
    share: () => {
      core.opened.isSharing.value = true;
    },
    start: () => {
      core.view.boardView.value?.changeStart('set');
    },
    template: () => {
      core.dialogs.isSavingTemplate.value = true;
    },
  };

  return { menuActions };
}
