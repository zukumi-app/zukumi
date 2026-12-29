import { showNotice } from '~/notice/notices';
import { setAnonymousNotes } from '~/rounds/anonymous-writing';
import type { AgendaDraft } from '~/workshop/agenda';
import type { WorkshopExit } from '~/workshop/exits';
import type { PageCore } from './core';

export interface PageAgendaPart {
  readonly openAgenda: (draft: AgendaDraft | null) => void;
  readonly openRoundStart: () => void;
  readonly closeAgenda: (unsaved: AgendaDraft | null) => void;
}

/** The agenda of the workshop. */
export function usePageAgenda(core: PageCore): PageAgendaPart {
  function openRoundStart(): void {
    core.view.roundPlaces.value = core.view.boardView.value?.startPlaces() ?? null;
  }

  function openAgenda(draft: AgendaDraft | null): void {
    core.workshop.agendaDraft.value = draft;
    core.workshop.isAgendaOpen.value = true;
  }

  /** A click beside the agenda closes it as well, so nothing prepared may be gone with it. */
  function closeAgenda(unsaved: AgendaDraft | null): void {
    core.workshop.isAgendaOpen.value = false;
    if (unsaved === null) return;
    showNotice({
      text: core.base.text('agenda.notSaved'),
      action: {
        label: core.base.text('agenda.goOn'),
        run: () => {
          openAgenda(unsaved);
        },
      },
    });
  }

  return { openAgenda, openRoundStart, closeAgenda };
}

export interface PageExitsPart {
  readonly goOn: (to: WorkshopExit) => void;
}

/** Where the menu of the workshop leads. */
export function usePageExits(core: PageCore): PageExitsPart {
  /** Out of the menu of the workshop. */
  function goOn(to: WorkshopExit): void {
    workshopExits[to]();
  }

  const workshopExits: Readonly<Record<WorkshopExit, () => void>> = {
    agenda: () => {
      core.agenda.openAgenda(null);
    },
    facilitators: () => {
      core.workshop.isNamingFacilitators.value = true;
    },
    finish: () => {
      core.opened.isClosing.value = true;
    },
    hide: () => {
      core.agenda.openRoundStart();
    },
    notes: () => {
      core.panels.panel.value = 'speaker';
    },
    ranking: () => {
      core.workshop.isRankingOpen.value = true;
    },
    reports: () => {
      core.panels.panel.value = 'reports';
    },
    sort: () => {
      core.people.sortRound();
    },
    summon: () => {
      core.workshop.gathering.summon();
    },
    turns: () => {
      core.panels.panel.value = 'turns';
    },
  };

  watch(
    () => core.workshop.roundMoment.value?.round.names === 'anonymous',
    (isAnonymous) => {
      setAnonymousNotes(isAnonymous);
    },
  );
  onBeforeUnmount(() => {
    setAnonymousNotes(false);
  });

  return { goOn };
}
