import type { Aside } from '@zukumi/model';
import type { BoardVersion } from '@zukumi/model/service';
import { reportsMark } from '~/reports/report-link';
import type { Panel } from './types';
import type { PageCore } from './core';

export interface PagePanelsPart {
  readonly panel: ShallowRef<Panel | null>;
  readonly isSearchOpen: ShallowRef<boolean>;
  readonly togglePanel: (name: Panel) => void;
  readonly isOutlineOpen: WritableComputedRef<boolean, boolean>;
  readonly toggleSearch: () => void;
  readonly isFrameListOpen: WritableComputedRef<boolean, boolean>;
}

interface PanelSurroundings {
  readonly base: { readonly route: Pick<PageCore['base']['route'], 'query' | 'hash'> };
  readonly workshop: { readonly powers: { readonly value: { readonly mayModerate: boolean } } };
  readonly view: {
    readonly boardView: { readonly value: Pick<ShownBoard, 'toggleSearch'> | null };
  };
}

type ShownBoard = NonNullable<PageCore['view']['boardView']['value']>;

/** What stands beside the board. */
export function usePagePanels(core: PanelSurroundings): PagePanelsPart {
  const panel = shallowRef<Panel | null>(
    // A second window of whoever presents.
    core.base.route.query['notes'] === undefined ? null : 'speaker',
  );
  const isSearchOpen = shallowRef(false);
  // Not before it is certain that the person may see them.
  watch(
    () => [core.base.route.hash, core.workshop.powers.value.mayModerate] as const,
    ([hash, mayModerate]) => {
      if (hash !== reportsMark || !mayModerate) return;
      panel.value = 'reports';
      isSearchOpen.value = false;
      // The same link has to work again.
      void navigateTo({ hash: '' }, { replace: true });
    },
    { immediate: true },
  );
  const isFrameListOpen = isPanel('frames');
  const isOutlineOpen = isPanel('outline');

  function isPanel(name: 'frames' | 'outline'): WritableComputedRef<boolean> {
    return computed({
      // Below the search nobody sees it.
      get: () => panel.value === name && !isSearchOpen.value,
      set: (isOpen) => {
        if (isOpen) {
          panel.value = name;
          isSearchOpen.value = false;
        } else if (panel.value === name) panel.value = null;
      },
    });
  }

  /** The search lies over the panels. One that is asked for takes its place. */
  function togglePanel(name: Panel): void {
    panel.value = panel.value === name && !isSearchOpen.value ? null : name;
    isSearchOpen.value = false;
  }

  /** Without its view, the board opens the search as soon as it can. */
  function toggleSearch(): void {
    if (core.view.boardView.value === null) isSearchOpen.value = !isSearchOpen.value;
    else core.view.boardView.value.toggleSearch();
  }

  return { panel, isSearchOpen, togglePanel, isOutlineOpen, toggleSearch, isFrameListOpen };
}

export interface PageDialogsPart {
  readonly boardDialog: ShallowRef<'details' | 'duplicate' | 'move' | null>;
  readonly isFileOpen: ShallowRef<boolean>;
  readonly isSavingTemplate: ShallowRef<boolean>;
  readonly versionPanel: ShallowRef<{ reload: () => Promise<void> } | null>;
  readonly viewed: ShallowRef<BoardVersion | null>;
  readonly versionRestored: (step: Aside | null) => void;
}

interface DialogSurroundings {
  readonly panels: Pick<PagePanelsPart, 'panel' | 'isSearchOpen'>;
  readonly view: { readonly boardView: { readonly value: Pick<ShownBoard, 'record'> | null } };
}

/** What lies over the board. */
export function usePageDialogs(core: DialogSurroundings): PageDialogsPart {
  /** The earlier state somebody is looking at. */
  const viewed = shallowRef<BoardVersion | null>(null);
  const versionPanel = shallowRef<{ reload: () => Promise<void> } | null>(null);
  const isFileOpen = shallowRef(false);
  const isSavingTemplate = shallowRef(false);

  /** What concerns the board as a whole. */
  const boardDialog = shallowRef<'details' | 'duplicate' | 'move' | null>(null);

  watch(core.panels.panel, (opened) => {
    if (opened !== null) core.panels.isSearchOpen.value = false;
  });

  /** The state before it is a version now, too. */
  function versionRestored(step: Aside | null): void {
    viewed.value = null;
    if (step !== null) core.view.boardView.value?.record(step);
    void versionPanel.value?.reload();
  }

  return { boardDialog, isFileOpen, isSavingTemplate, versionPanel, viewed, versionRestored };
}
