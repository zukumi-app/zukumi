import { usePersonName } from '~/people/use-person-name';
import { useBoardPresentation } from '~/presentation/board-presentation';
import type { StartPlaces } from '~/rounds/start-places';
import { usePlaceText } from '~/teams/use-place-text';
import type { AgendaDraft } from '~/workshop/agenda';
import { useBoardWorkshop, type BoardWorkshop } from '~/workshop/board-workshop';
import type { PageBoard } from './types';
import type { Workshop } from '~/workshop/use-workshop';
import type { PageCore } from './core';

export interface PageViewPart {
  readonly boardView: ShallowRef<PageBoard | null>;
  readonly roundPlaces: ShallowRef<StartPlaces | null>;
  readonly workshopMenu: ShallowRef<{ open: () => void } | null>;
  readonly isMenuWanted: ShallowRef<boolean>;
}

/** The open board and the menu of the workshop. */
export function usePageView(): PageViewPart {
  const boardView = shallowRef<PageBoard | null>(null);

  /** Somebody has clicked the button before the menu for it was there. */
  const isMenuWanted = shallowRef(false);
  const workshopMenu = shallowRef<{ open: () => void } | null>(null);

  watch(workshopMenu, (menu) => {
    if (menu === null || !isMenuWanted.value) return;
    isMenuWanted.value = false;
    menu.open();
  });

  /** Where a round can take place, while its settings are open. */
  const roundPlaces = shallowRef<StartPlaces | null>(null);

  return { boardView, roundPlaces, workshopMenu, isMenuWanted };
}

export interface PageWorkshopPart {
  readonly workshop: BoardWorkshop['workshop'];
  readonly powers: BoardWorkshop['powers'];
  readonly gathering: BoardWorkshop['gathering'];
  readonly isIncognito: ComputedRef<boolean>;
  readonly isRankingOpen: ShallowRef<boolean>;
  readonly receive: BoardWorkshop['receive'];
  readonly workshopState: Workshop['state'];
  readonly round: BoardWorkshop['round'];
  readonly roundMoment: BoardWorkshop['round']['moment'];
  readonly agendaDraft: ShallowRef<AgendaDraft | null>;
  readonly isAgendaOpen: ShallowRef<boolean>;
  readonly isNamingFacilitators: ShallowRef<boolean>;
  readonly voting: BoardWorkshop['voting'];
  readonly shownVote: BoardWorkshop['shownVote'];
  readonly incognito: BoardWorkshop['incognito'];
  readonly missed: BoardWorkshop['gathering']['missed'];
  readonly followed: BoardWorkshop['gathering']['followed'];
  readonly roundProgress: BoardWorkshop['round']['progress'];
  readonly hideResult: BoardWorkshop['hideResult'];
}

/** The workshop on the board. */
export function usePageWorkshop(core: PageCore): PageWorkshopPart {
  const { workshop, powers, gathering, round, incognito, receive, voting, shownVote, hideResult } =
    useBoardWorkshop(core.base.id, {
      session: core.opened.session,
      right: core.access.right,
      isVisit: core.access.isVisit,
      handle: core.view.boardView,
    });
  const isIncognito = computed(() => incognito.value !== null);
  const isRankingOpen = shallowRef(false);
  const isAgendaOpen = shallowRef(false);

  /** Steps to go on with, `null` for the saved ones. */
  const agendaDraft = shallowRef<AgendaDraft | null>(null);
  const isNamingFacilitators = shallowRef(false);
  const { followed, missed } = gathering;
  const { moment: roundMoment, progress: roundProgress } = round;

  /** Arrives over the live connection, so that everybody sees the same. */
  const workshopState = workshop.state;

  return {
    workshop,
    powers,
    gathering,
    isIncognito,
    isRankingOpen,
    receive,
    workshopState,
    round,
    roundMoment,
    agendaDraft,
    isAgendaOpen,
    isNamingFacilitators,
    voting,
    shownVote,
    incognito,
    missed,
    followed,
    roundProgress,
    hideResult,
  };
}

export interface PagePresentingPart {
  readonly isFull: ReturnType<typeof useBoardPresentation>['fullScreen']['isOn'];
  readonly presentation: ReturnType<typeof useBoardPresentation>['presentation'];
  readonly slides: ReturnType<typeof useBoardPresentation>['slides'];
  readonly slide: ReturnType<typeof useBoardPresentation>['presentation']['slide'];
  readonly presenter: ReturnType<typeof useBoardPresentation>['presentation']['presenter'];
  readonly fullScreen: ReturnType<typeof useBoardPresentation>['fullScreen'];
  readonly personName: ReturnType<typeof usePersonName>;
  readonly presentedFrame: ReturnType<typeof useBoardPresentation>['presentation']['frame'];
  readonly placeText: ReturnType<typeof usePlaceText>;
}

/** The presentation, and how people and places are called. */
export function usePagePresenting(core: PageCore): PagePresentingPart {
  const { presentation, slides, fullScreen } = useBoardPresentation({
    workshop: core.workshop.workshop,
    powers: core.workshop.powers,
    gathering: core.workshop.gathering,
    board: core.view.boardView,
    isLive: () => core.opened.session.value?.connection.type === 'live',
  });
  const { slide, frame: presentedFrame, presenter } = presentation;
  const { isOn: isFull } = fullScreen;
  const personName = usePersonName();
  const placeText = usePlaceText();

  return {
    isFull,
    presentation,
    slides,
    slide,
    presenter,
    fullScreen,
    personName,
    presentedFrame,
    placeText,
  };
}
