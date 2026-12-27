<script setup lang="ts">
import {
  can,
  type BoardDetails,
  type ClosedBoard,
  type FoundBoard,
  type BoardObject,
  type BoardPatch,
  type BoardVersion,
  type Id,
  type PeopleOnBoard,
  type Report,
  type RoundInfo,
} from '@zukumi/model';
import { announce } from '~/announce/announcer';
import { ApiError, failureCode } from '~/api/request';
import { changeBoard, changeFavorite, findBoard } from '~/api/routes';
import { useChoices } from '~/api/use-choices';
import BoardHeader from '~/board/BoardHeader.vue';
import type { MoreAction } from '~/board/more-action';
import type { CommentedBoard } from '~/comments/board-comments';
// Not loaded later: whoever starts a comment types at once, and no letter may be lost.
import CommentsButton from '~/comments/CommentsButton.vue';
import { useLaterComments } from '~/comments/later-comments';
import { listenForEarlyKeys } from '~/keyboard/early-keys';
import { isFree } from '~/keyboard/free-focus';
import { isMac } from '~/keyboard/platform';
import type { ExportPurpose } from '~/exporting/choices';
import { isLinkGuest } from '~/joining/link-guest';
import type { SessionState, TalkMessage, WorkshopMessage } from '~/connection/board-session';
import PageHeader from '~/look/PageHeader.vue';
import { untilLoaded } from '~/loading/retry';
import { useAskAgain } from '~/loading/use-ask-again';
import { useLaterParts } from '~/loading/use-later-parts';
import { useLaterTexts } from '~/loading/use-later-texts';
import { showNotice } from '~/notice/notices';
import { mayCopy } from '~/overview/may-copy';
import type { BoardHandle } from '~/follow/gathering';
import { presentPersons } from '~/people/present';
import type { AssignableObject, Figures } from '~/people/use-figures';
import { usePersonName } from '~/people/use-person-name';
import { useBoardPresentation } from '~/presentation/board-presentation';
import { setAnonymousNotes } from '~/rounds/anonymous-writing';
import { reportsMark } from '~/reports/report-link';
import { useReports, type OpenReport } from '~/reports/use-reports';
import type { StartPlaces } from '~/rounds/start-places';
import { useQuotaNotice } from '~/quotas/use-quota-notice';
import { isFixed } from '~/selection/fixed';
import { currentMe } from '~/session/session';
import { usePlaceText } from '~/teams/use-place-text';
import { mayKeepAsTemplate } from '~/templates/may-keep';
import { areTurnsOffered } from '~/turns/offered';
import type { WorkshopExit } from '~/workshop/exits';
import { useBoardWorkshop } from '~/workshop/board-workshop';
import { isWorkshop } from '~/workshop/control';
import { useAttempt } from '~/workshop/use-attempt';
import WorkshopButton from '~/workshop/WorkshopButton.vue';

definePageMeta({
  areas: ['board'],
  laterAreas: ['boardParts', 'comments', 'notes', 'objects', 'rounds', 'workshop'],
});

const { part, partWithField, rarePart, loadAhead } = useLaterParts();
// The overview does without the canvas and everything around it.
const BoardView = defineAsyncComponent({
  loader: () => import('~/board/BoardView.vue'),
  onError: (error, _retry, fail) => {
    isViewMissing = true;
    problem.value = error;
    fail();
  },
});
const loadCommentCard = () => import('~/comments/CommentCard.vue');
const NewCommentCard = partWithField(loadCommentCard, { keepsText: true });
/** Shows what others have written first, so it takes no focus. */
const ThreadCard = part(loadCommentCard);
const CommentPanel = part(() => import('~/comments/CommentPanel.vue'));
const FollowBar = part(() => import('~/follow/FollowBar.vue'));
const PresentationBar = part(() => import('~/presentation/PresentationBar.vue'));
const FacilitatorsDialog = rarePart(() => import('~/workshop/FacilitatorsDialog.vue'));
const PresenterNotes = part(() => import('~/presentation/PresenterNotes.vue'));
const ReportDialog = rarePart(() => import('~/reports/ReportDialog.vue'));
const ReportPanel = part(() => import('~/reports/ReportPanel.vue'));
const RoundBar = part(() => import('~/rounds/RoundBar.vue'));
const RoundNext = part(() => import('~/rounds/RoundNext.vue'));
const RoundStart = part(() => import('~/rounds/RoundStart.vue'));
const SummonsBar = part(() => import('~/follow/SummonsBar.vue'));
const VoteBar = part(() => import('~/votes/VoteBar.vue'));
const VoteRanking = part(() => import('~/votes/VoteRanking.vue'));
const AgendaEditor = part(() => import('~/workshop/AgendaEditor.vue'));
/** Somebody has clicked the button before the menu for it was there. */
const isMenuWanted = shallowRef(false);
/** The button has its place at once, so that nothing beside it moves when the menu arrives. */
const WorkshopMenu = part(
  () => import('~/workshop/WorkshopMenu.vue'),
  () =>
    h(WorkshopButton, {
      onClick: () => {
        isMenuWanted.value = !isMenuWanted.value;
      },
    }),
);
const WorkshopStrip = part(() => import('~/workshop/WorkshopStrip.vue'));
const BoardEnded = part(() => import('~/board/BoardEnded.vue'));
const withTexts = useAreaLoader();
const BoardDialogs = rarePart(
  withTexts(['boards', 'sharing', 'teams'], () => import('~/board/BoardDialogs.vue')),
);
const BoardSettings = rarePart(
  withTexts(['boards', 'exporting'], () => import('~/board/BoardSettings.vue')),
);
const BoardFileDialog = rarePart(
  withTexts(['history'], () => import('~/board-file/BoardFileDialog.vue')),
);
const DeletedPanel = rarePart(withTexts(['history'], () => import('~/versions/DeletedPanel.vue')));
const EventPanel = rarePart(withTexts(['history'], () => import('~/versions/EventPanel.vue')));
const SaveTemplateDialog = rarePart(
  withTexts(['templates'], () => import('~/templates/SaveTemplateDialog.vue')),
);
const VersionPanel = rarePart(withTexts(['history'], () => import('~/versions/VersionPanel.vue')));
const VersionView = rarePart(withTexts(['history'], () => import('~/versions/VersionView.vue')));
const TurnsBar = rarePart(withTexts(['turns'], () => import('~/turns/TurnsBar.vue')));
const PeoplePanel = rarePart(
  withTexts(['figures', 'sharing'], () => import('~/people/PeoplePanel.vue')),
);
const PlanPanel = rarePart(withTexts(['figures'], () => import('~/people/PlanPanel.vue')));
const TurnsPanel = rarePart(withTexts(['turns'], () => import('~/turns/TurnsPanel.vue')));
const ShareDialog = rarePart(withTexts(['sharing'], () => import('~/access/ShareDialog.vue')));
const GiveReason = rarePart(withTexts(['sharing'], () => import('~/access/GiveReason.vue')));
const AskForAccess = rarePart(withTexts(['sharing'], () => import('~/access/AskForAccess.vue')));

const route = useRoute();
const text = useText();
const problemText = useProblemText();

const id = String(route.params.id);
const board = shallowRef<BoardDetails | null>(null);
/** The administration has to give a reason first. */
const closed = shallowRef<ClosedBoard | null>(null);
const session = shallowRef<SessionState | null>(null);
const problem = shallowRef<unknown>(null);
const earlyKeys = listenForEarlyKeys({
  isMac,
  isFree: () => problem.value === null && closed.value === null && isFree(document.activeElement),
});
watch([problem, closed], earlyKeys.clear);
onBeforeUnmount(earlyKeys.close);
const isSharing = shallowRef(false);
const areSettingsOpen = shallowRef(false);
const isUnsavedOpen = shallowRef(false);
const isHelpOpen = shallowRef(false);
const exporting = shallowRef<ExportPurpose | null>(null);
const isClosing = shallowRef(false);
const ending = useAttempt();

/** The board was there a moment ago, so the access has ended while it opened. */
const hasLostAccess = computed(() => {
  if (board.value === null || problem.value === null) return false;
  const code = failureCode(problem.value);
  // The session of a guest ends together with the access.
  return code === 'not_found' || (code === 'signed_out' && isLinkGuest.value);
});

/** Missing or without access. The server does not say which. */
const isMissing = computed(() => failureCode(problem.value) === 'not_found');

const right = computed(() => session.value?.right ?? board.value?.right ?? 'none');
/** The administration has given a reason and may only look and edit. */
const isVisit = computed(() => board.value?.isVisit === true);

const boardView = useTemplateRef<
  BoardHandle &
    CommentedBoard & {
      bringBack(objects: readonly Id[]): void;
      insertFromFile(objects: readonly BoardObject[]): Promise<void>;
      allObjects(): BoardObject[];
      startPlaces(): StartPlaces | null;
      changeStart(what: 'set' | 'remove'): void;
      sortRound(area: RoundInfo['area']): void;
      toggleSearch(): void;
      objectOf(object: Id): BoardObject | undefined;
      askToHide(object: Id): void;
      removeObject(object: Id): void;
      placing(): Figures | null;
      assignable(): AssignableObject | null;
      counts(): ReadonlyMap<Id, number> | null;
      loadPeople(): Promise<PeopleOnBoard>;
      /** Every click on a note gives it to this person from now on. */
      hold(person: Id): void;
    }
>('boardView');
const workshopMenu = useTemplateRef<{ open(): void; prepareVote(): void }>('workshopMenu');
watch(workshopMenu, (menu) => {
  if (menu === null || !isMenuWanted.value) return;
  isMenuWanted.value = false;
  menu.open();
});
/** Where a round can take place, while its settings are open. */
const roundPlaces = shallowRef<StartPlaces | null>(null);
const { workshop, powers, gathering, round, incognito, receive, voting, shownVote, hideResult } =
  useBoardWorkshop(id, session, right, isVisit, boardView);
const isIncognito = computed(() => incognito.value !== null);
const isRankingOpen = shallowRef(false);
const isAgendaOpen = shallowRef(false);
const isNamingFacilitators = shallowRef(false);
const { followed, missed } = gathering;
const { moment: roundMoment, progress: roundProgress } = round;
/** Arrives over the live connection, so that everybody sees the same. */
const workshopState = workshop.state;
const { presentation, slides, fullScreen } = useBoardPresentation({
  workshop,
  powers,
  gathering,
  board: boardView,
});
const { slide, frame: presentedFrame, presenter } = presentation;
const { isOn: isFull } = fullScreen;
const personName = usePersonName();
const placeText = usePlaceText();
const { comments, whenThere } = useLaterComments(id, session, right, boardView, isIncognito);
const unread = computed(() => comments.value?.unread.value ?? 0);
const reports = useReports(
  id,
  computed(() => powers.value.mayModerate),
  {
    objectOf: (object) => boardView.value?.objectOf(object),
    threadOf: (thread) => comments.value?.threads.value?.get(thread),
  },
);
const openReports = computed(
  () => reports.open.value?.length ?? (reports.problem.value === null ? 0 : null),
);
watch(openReports, (count, before) => {
  if ((count ?? 0) > (before ?? 0)) announce(text('reports.open', { count: count ?? 0 }));
});
/** The comment the person is about to report. */
const reportedComment = shallowRef<Report | null>(null);
/** What stands beside the board, at most one at a time. */
type Panel =
  | 'comments'
  | 'deleted'
  | 'events'
  | 'frames'
  | 'outline'
  | 'people'
  | 'plan'
  | 'reports'
  | 'speaker'
  | 'turns'
  | 'versions';
const panel = shallowRef<Panel | null>(
  // A second window of whoever presents.
  route.query.notes === undefined ? null : 'speaker',
);
const isSearchOpen = shallowRef(false);
// Not before it is certain that the person may see them.
watch(
  () => [route.hash, powers.value.mayModerate] as const,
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
/** The earlier state somebody is looking at. */
const viewed = shallowRef<BoardVersion | null>(null);
const versionPanel = useTemplateRef<{ reload(): Promise<void> }>('versionPanel');
const isFileOpen = shallowRef(false);
const isSavingTemplate = shallowRef(false);
/** What concerns the board as a whole. */
const boardDialog = shallowRef<'details' | 'duplicate' | 'move' | null>(null);

/** The search lies over the panels. One that is asked for takes its place. */
function togglePanel(name: Panel): void {
  panel.value = panel.value === name && !isSearchOpen.value ? null : name;
  isSearchOpen.value = false;
}
/** Without its view, the board opens the search as soon as it can. */
function toggleSearch(): void {
  if (boardView.value === null) isSearchOpen.value = !isSearchOpen.value;
  else boardView.value.toggleSearch();
}
watch(panel, (opened) => {
  if (opened !== null) isSearchOpen.value = false;
});

function act(action: MoreAction): void {
  switch (action) {
    case 'comments':
    case 'deleted':
    case 'events':
    case 'people':
    case 'versions':
      togglePanel(action);
      break;
    case 'details':
    case 'duplicate':
    case 'move':
      boardDialog.value = action;
      break;
    case 'export':
      exporting.value = 'save';
      break;
    case 'favorite':
      void switchFavorite();
      break;
    case 'file':
      isFileOpen.value = true;
      break;
    case 'help':
      isHelpOpen.value = true;
      break;
    case 'no_start':
      boardView.value?.changeStart('remove');
      break;
    case 'outline':
      isOutlineOpen.value = !isOutlineOpen.value;
      break;
    case 'print':
      exporting.value = 'print';
      break;
    case 'search':
      toggleSearch();
      break;
    case 'settings':
      areSettingsOpen.value = true;
      break;
    case 'share':
      isSharing.value = true;
      break;
    case 'start':
      boardView.value?.changeStart('set');
      break;
    case 'template':
      isSavingTemplate.value = true;
      break;
  }
}

/** The state before it is a version now, too. */
function versionRestored(): void {
  viewed.value = null;
  void versionPanel.value?.reload();
}

/** On a narrow page the list would hide the place it leads to. */
function makeRoom(): void {
  if (matchMedia('(width < 820px)').matches) panel.value = null;
}

function openFromList(thread: Id): void {
  makeRoom();
  whenThere((comments) => {
    comments.open(thread);
  });
}

/** The list lies over the board. */
function showRanked(object: Id): void {
  isRankingOpen.value = false;
  boardView.value?.showObject(object);
}

function showReported(report: OpenReport): void {
  makeRoom();
  if (report.type === 'object') boardView.value?.showObject(report.object.id);
  else comments.value?.open(report.thread.id);
}

function mayRemoveReported(report: OpenReport): boolean {
  return report.type === 'object'
    ? !report.isHidden && !isFixed(report.object, can(right.value, 'protect'))
    : can(right.value, 'delete_comments') || report.comment.author === currentMe.value?.person.id;
}

function removeReported(report: OpenReport): void {
  if (report.type === 'object') boardView.value?.removeObject(report.object.id);
  else void comments.value?.remove(report.comment.id, report.thread.id);
}

function askToReport(comment: Id): void {
  const thread = comments.value?.openedThread.value?.id;
  if (thread !== undefined) reportedComment.value = { thread, comment };
}

// Messages can lead to notices and announcements, whose texts arrive after the first picture.
let hasLaterTexts = false;
const laterTexts = untilLoaded(useLaterTexts(), useAskAgain())().then(() => {
  hasLaterTexts = true;
});

/** At once whenever possible, and always in the order in which the messages came. */
function onceReadable(act: () => void): void {
  if (hasLaterTexts) act();
  else void laterTexts.then(act);
}

function receiveWorkshop(message: WorkshopMessage): void {
  onceReadable(() => {
    // A new connection may have missed some.
    if (message.type === 'connected' || message.type === 'reports_changed') void reports.load();
    receive(message);
  });
}

function receiveTalk(message: TalkMessage): void {
  onceReadable(() => {
    whenThere((comments) => {
      comments.receive(message);
    });
  });
}
const warnAboutQuota = useQuotaNotice();

const votes = computed(
  () =>
    new Map(workshopState.value?.vote?.result?.ranking.map(({ object, votes }) => [object, votes])),
);

/** After a reload nobody knows any more where the round was, so everything can be sorted. */
function sortRound(): void {
  boardView.value?.sortRound(round.ended.value?.area ?? { type: 'board' });
}

async function loadPeople(): Promise<PeopleOnBoard> {
  return (await boardView.value?.loadPeople()) ?? { people: [], assignable: [] };
}

/** Everybody who can have a turn, the own person first. */
const everybody = computed(() => {
  const me = currentMe.value?.person;
  if (me === undefined) return [];
  return [me, ...presentPersons(session.value?.people ?? [], me.id)];
});

const mayStartRound = computed(() => powers.value.mayControl && roundMoment.value === null);

function openRoundStart(): void {
  roundPlaces.value = boardView.value?.startPlaces() ?? null;
}

/** Out of the menu of the workshop. */
function goOn(to: WorkshopExit): void {
  switch (to) {
    case 'agenda':
      isAgendaOpen.value = true;
      break;
    case 'facilitators':
      isNamingFacilitators.value = true;
      break;
    case 'finish':
      isClosing.value = true;
      break;
    case 'hide':
      openRoundStart();
      break;
    case 'notes':
      panel.value = 'speaker';
      break;
    case 'ranking':
      isRankingOpen.value = true;
      break;
    case 'reports':
      panel.value = 'reports';
      break;
    case 'summon':
      gathering.summon();
      break;
    case 'turns':
      panel.value = 'turns';
      break;
  }
}

watch(
  () => roundMoment.value?.round.names === 'anonymous',
  (isAnonymous) => {
    setAnonymousNotes(isAnonymous);
  },
);
onBeforeUnmount(() => {
  setAnonymousNotes(false);
});

/** Without its view, nothing on the page can hold anything unsaved. */
let isViewMissing = false;

function show(found: FoundBoard): void {
  board.value = found.needsReason ? null : found;
  closed.value = found.needsReason ? found : null;
}

/** Quietly, because until somebody allows it the answer stays the same. */
async function lookAgain(): Promise<void> {
  const found = await findBoard(id).catch(() => null);
  if (found === null || problem.value === null) return;
  problem.value = null;
  show(found);
}

async function load(): Promise<void> {
  // Some browsers do not ask for a file again that was missing once.
  if (isViewMissing) globalThis.location.reload();
  problem.value = null;
  try {
    show(await findBoard(id));
  } catch (error) {
    problem.value = error;
  }
}

/** Someone else has renamed the board or changed its language. A failure only leaves the old name in place. */
async function refresh(): Promise<void> {
  const found = await findBoard(id).catch(() => null);
  if (found !== null) show(found);
}

const changesUnderWay = shallowRef(0);
let changes = Promise.resolve();
/** One after the other, because each needs the version the one before has led to. */
function change(patch: BoardPatch): Promise<void> {
  changes = changes.then(() => save(patch));
  return changes;
}

async function save(patch: BoardPatch): Promise<void> {
  const before = board.value;
  if (before === null) return;
  changesUnderWay.value += 1;
  board.value = { ...before, ...patch };
  try {
    board.value = await changeBoard(id, patch, before.version);
  } catch (error) {
    board.value = before;
    if (error instanceof ApiError && error.code === 'version_mismatch') await refresh();
    showNotice({ text: problemText(error) });
  } finally {
    changesUnderWay.value -= 1;
  }
}

const favorites = useChoices(
  async (_board, isFavorite: boolean) => {
    await changeFavorite(id, isFavorite);
    if (board.value !== null) board.value = { ...board.value, isFavorite };
    showNotice({ text: text(isFavorite ? 'board.menu.favorited' : 'board.menu.unfavorited') });
  },
  (error) => {
    showNotice({ text: problemText(error) });
  },
);

/** The board as the person has just chosen it, before the server has answered. */
function withChoice(found: BoardDetails): BoardDetails {
  const isFavorite = favorites.waiting(id);
  return isFavorite === undefined ? found : { ...found, isFavorite };
}

async function switchFavorite(): Promise<void> {
  if (board.value === null) return;
  await favorites.choose(id, !withChoice(board.value).isFavorite);
}

// The board is of use from then on.
watch(session, loadAhead, { once: true });

void load().then(() => {
  onceReadable(() => {
    if (board.value?.right === 'full') void warnAboutQuota(id);
  });
});
useHead({ title: () => (board.value ?? closed.value)?.name ?? text('app.name') });
</script>

<template>
  <!-- A reload waits for the mark, because these texts would be gone. -->
  <div
    class="board-page flex h-dvh flex-col overflow-hidden"
    :class="{ full: isFull }"
    :data-unsent="comments?.hasUnsent.value ? '' : undefined"
  >
    <!-- The menu of the browser would print the page, bars and all, but without what is on the canvas. -->
    <p class="print-hint">{{ text('board.printHint') }}</p>
    <template v-if="board && !problem">
      <!--
        The first stop of the page, for everybody who cannot use the canvas. Safari leaves out buttons
        without an explicit place in the order.
      -->
      <button
        type="button"
        tabindex="0"
        class="floating absolute top-2 left-2 z-50 min-h-11 px-4 text-label not-focus:sr-only"
        @click="isOutlineOpen = true"
      >
        {{ text('commands.outline') }}
      </button>
      <BoardHeader
        :board="withChoice(board)"
        :right="right"
        :session="session"
        :unread="unread"
        :may-change="can(right, 'change_board') && !board.isVisit"
        :may-share="can(right, 'manage_access') || board.isVisit"
        :is-settled="workshopState !== null"
        :is-saving="changesUnderWay > 0"
        :is-outline-open="isOutlineOpen"
        :is-search-open="isSearchOpen"
        :are-people-open="panel === 'people'"
        :may-follow="!isIncognito"
        @drag-person="(person, event) => boardView?.placing()?.drag(person, event)"
        @rename="change({ name: $event })"
        @act="act"
        @unsaved="isUnsavedOpen = true"
        @follow="gathering.follow"
      >
        <template #comments>
          <CommentsButton
            class="max-sm:hidden"
            :unread="unread"
            :is-open="panel === 'comments'"
            @toggle="togglePanel('comments')"
          />
        </template>
        <template #workshop="{ present }">
          <WorkshopMenu
            v-if="workshopState && currentMe && powers.mayModerate"
            ref="workshopMenu"
            :workshop="workshop"
            :own="currentMe.person.id"
            :state="workshopState"
            :powers="powers"
            :present="present"
            :voting="voting"
            :reports="openReports"
            :frames-of="() => boardView?.frames() ?? []"
            :may-name="can(right, 'manage_access') && !isVisit"
            :may-hide="mayStartRound"
            :offers-turns="areTurnsOffered"
            :presentation="presentation"
            :has-slides="slides.length > 0"
            @leave="goOn"
          />
        </template>
      </BoardHeader>
      <main class="flex min-h-0 flex-1 flex-col">
        <BoardView
          ref="boardView"
          v-model:unsaved="isUnsavedOpen"
          v-model:help="isHelpOpen"
          v-model:exporting="exporting"
          v-model:closing="isClosing"
          v-model:frame-list="isFrameListOpen"
          v-model:outline="isOutlineOpen"
          v-model:searching="isSearchOpen"
          :board="board"
          :clock="workshop.clock"
          :early-keys="earlyKeys"
          :voting="voting"
          :is-result-shown="shownVote !== null"
          :pins="comments?.pins.value ?? []"
          :may-comment="can(right, 'comment')"
          :round="roundMoment"
          :incognito="incognito"
          :is-moderating="
            currentMe !== null && workshopState?.moderator?.person.id === currentMe.person.id
          "
          :phase-tools="workshopState?.tools ?? null"
          :leads-round="powers.mayControl"
          :may-start-round="mayStartRound"
          :may-hide="powers.mayModerate"
          :add-late="round.addLate"
          :votes="votes"
          :finish-workshop="() => ending.attempt(() => workshop.finish())"
          :has-history="can(right, 'see_history')"
          :slide="slide"
          :is-full="isFull"
          @hide="openRoundStart()"
          @strayed="presentation.strayed"
          @turn="presentation.turn"
          @talk="receiveTalk"
          @comment="(place) => whenThere((comments) => comments.begin(place))"
          @pin="comments?.press($event)"
          @session="session = $event"
          @workshop="receiveWorkshop"
          @changed="refresh"
          @failed="problem = $event"
          @start="change({ startView: $event })"
          @settings="areSettingsOpen = true"
          @allow-assigning="change({ allowsAssigning: true })"
        >
          <template #strip="{ laser }">
            <SummonsBar v-if="missed" :by="missed" @stay="gathering.stay" @join="gathering.join" />
            <PresentationBar
              v-if="presenter"
              :presentation="presentation"
              :is-full="isFull"
              :is-laser-on="laser === null ? null : laser.isOn"
              @laser="laser?.toggle()"
              @full="$event ? fullScreen.enter() : fullScreen.exit()"
              @notes="togglePanel('speaker')"
            />
            <RoundNext
              v-if="incognito && !roundMoment && powers.mayModerate"
              :may-control="powers.mayControl"
              :is-busy="round.isBusy.value"
              @sort="sortRound"
              @vote="workshopMenu?.prepareVote()"
              @again="openRoundStart()"
              @turn-off="round.turnOff(incognito.round)"
            />
            <FollowBar
              v-if="followed && !missed"
              :name="personName(followed)"
              @stop="gathering.stop"
            />
            <WorkshopStrip
              v-if="workshopState"
              :workshop="workshop"
              :may-control="powers.mayControl"
              :is-audible="currentMe?.preferences.timerSound ?? true"
              :is-counting="roundMoment !== null && roundMoment.phase !== 'running'"
            >
              <template v-if="roundMoment" #round>
                <RoundBar
                  :moment="roundMoment"
                  :progress="roundProgress"
                  :frames-of="() => boardView?.frames() ?? []"
                  :is-done="round.isDone.value"
                  :may-write="can(right, 'edit_objects') && !isVisit"
                  :may-control="powers.mayControl"
                  :is-busy="round.isBusy.value"
                  @done="round.tellDone"
                  @continue="round.goOn"
                />
              </template>
            </WorkshopStrip>
            <TurnsBar
              v-if="areTurnsOffered && workshopState?.turns"
              :workshop="workshop"
              :turns="workshopState.turns"
              :own="currentMe?.person.id ?? null"
              :may-control="powers.mayControl"
            />
            <!-- A result waits until the presentation is over, the slides need the room. -->
            <VoteBar
              v-if="shownVote && (shownVote.result === null || !presenter)"
              :voting="voting"
              :vote="shownVote"
              :may-control="powers.mayControl"
              @ranking="isRankingOpen = true"
              @hide="hideResult"
            />
          </template>
          <template #panel>
            <CommentPanel
              v-if="panel === 'comments' && comments"
              v-model:filter="comments.filter.value"
              :threads="comments.threads.value"
              :people="comments.people.value"
              :read-until="comments.readUntil.value"
              :own="comments.own.value"
              :opened="comments.openedThread.value?.id ?? null"
              :name-of="comments.nameOf"
              @open="openFromList"
              @close="panel = null"
            />
            <VersionPanel
              v-else-if="panel === 'versions'"
              ref="versionPanel"
              :board="board.id"
              :opened="viewed?.id ?? null"
              :may-delete="right === 'full'"
              @open="viewed = $event"
              @close="panel = null"
            />
            <DeletedPanel
              v-else-if="panel === 'deleted'"
              :board="board.id"
              :may-erase="right === 'full'"
              @restore="boardView?.bringBack($event)"
              @close="panel = null"
            />
            <EventPanel v-else-if="panel === 'events'" :board="board.id" @close="panel = null" />
            <ReportPanel
              v-else-if="panel === 'reports' && powers.mayModerate && comments"
              :board="board.id"
              :reports="reports"
              :display="board.authorDisplay"
              :name-of="comments.nameOf"
              :may-remove="mayRemoveReported"
              @show="showReported"
              @remove="removeReported"
              @hide="boardView?.askToHide($event)"
              @close="panel = null"
            />
            <PeoplePanel
              v-else-if="panel === 'people' && currentMe"
              :board="id"
              :people="everybody"
              :own="currentMe.person.id"
              :may-edit="can(right, 'edit_objects')"
              :may-share="can(right, 'manage_access')"
              :may-follow="!isIncognito"
              :may-lead="areTurnsOffered && powers.mayControl"
              :may-remove="powers.mayModerate"
              :frames="boardView?.frames() ?? []"
              :target="boardView?.assignable() ?? null"
              :counts="boardView?.counts() ?? null"
              :load-people="loadPeople"
              @hold="boardView?.hold($event)"
              @follow="gathering.follow"
              @drag="(person, event) => boardView?.placing()?.drag(person, event)"
              @place="(person, frame) => boardView?.placing()?.place(person, frame)"
              @assign="(person, object) => boardView?.placing()?.assign(person, [object])"
              @plan="panel = 'plan'"
              @turns="panel = 'turns'"
              @invite="isSharing = true"
              @close="panel = null"
            />
            <PlanPanel
              v-else-if="panel === 'plan'"
              :people="everybody"
              :frames="boardView?.frames() ?? []"
              @all="boardView?.placing()?.previewAll($event)"
              @groups="boardView?.placing()?.previewGroups($event)"
              @frames="boardView?.placing()?.previewFrames($event)"
              @apply="
                boardView
                  ?.placing()
                  ?.confirm()
                  .then(() => (panel = 'people'))
              "
              @end="boardView?.placing()?.close()"
              @close="panel = 'people'"
            />
            <TurnsPanel
              v-else-if="panel === 'turns' && powers.mayControl"
              :workshop="workshop"
              :people="everybody"
              @close="panel = null"
            />
            <PresenterNotes
              v-else-if="panel === 'speaker' && powers.mayControl"
              :board="board.id"
              :slides="slides"
              :shown="presentation.isPresenting.value ? presentedFrame : null"
              @turn="presentation.turn"
              @close="panel = null"
            />
          </template>
          <template #card="{ tipOf, area }">
            <VersionView
              v-if="viewed"
              :key="viewed.id"
              :board="board"
              :version="viewed"
              :may-copy="mayCopy({ ...board, right })"
              @restored="versionRestored"
              @close="viewed = null"
            />
            <component
              :is="comments.openedThread.value ? ThreadCard : NewCommentCard"
              v-if="comments?.opened.value && comments.anchor.value"
              :key="comments.draftKey.value"
              v-model:draft="comments.draft.value"
              :thread="comments.openedThread.value"
              :tip="tipOf(comments.anchor.value)"
              :area="area"
              :people="comments.people.value"
              :own="comments.own.value"
              :name-of="comments.nameOf"
              :mentionable="comments.mentionable"
              :changes="comments.changes.value"
              :may-write="can(right, 'comment')"
              :may-delete="can(right, 'delete_comments')"
              :is-paused="isIncognito"
              :is-busy="comments.isBusy.value"
              @close="comments.close"
              @send="comments.send"
              @edit="comments.edit"
              @change="comments.keepChange"
              @remove="comments.remove"
              @report="askToReport"
              @resolve="comments.resolve"
              @copy-link="comments.copyLink"
              @invite="comments.invite"
            />
          </template>
        </BoardView>
      </main>
      <AgendaEditor
        v-if="isAgendaOpen && workshopState"
        :workshop="workshop"
        :state="workshopState"
        :frames="boardView?.frames() ?? []"
        @close="isAgendaOpen = false"
      />
      <FacilitatorsDialog
        v-if="isNamingFacilitators"
        :board="id"
        :workshop="workshop"
        :present="everybody.slice(1)"
        @close="isNamingFacilitators = false"
      />
      <VoteRanking
        v-if="isRankingOpen && workshopState?.vote"
        :board="id"
        :latest="workshopState.vote.id"
        :name-of="(object) => boardView?.nameOf(object) ?? null"
        @show="showRanked"
        @close="isRankingOpen = false"
      />
      <RoundStart
        v-if="roundPlaces"
        :board="board.id"
        :present="everybody.length"
        :places="roundPlaces"
        :may-open-for-all="can(right, 'manage_access')"
        :is-open-for-all="workshopState?.isOpenForEditing ?? false"
        :start="round.start"
        :open-for-all="() => workshop.change({ isOpenForEditing: true })"
        @close="roundPlaces = null"
      />
      <SaveTemplateDialog
        v-if="isSavingTemplate && mayKeepAsTemplate(board, right)"
        :board="board"
        :frames="boardView?.frames() ?? []"
        @close="isSavingTemplate = false"
      />
      <BoardDialogs
        v-if="boardDialog"
        :board="{ ...board, right }"
        :shown="boardDialog"
        :objects="boardView?.allObjects().length ?? 0"
        @moved="board = $event"
        @close="boardDialog = null"
      />
      <BoardFileDialog
        v-if="isFileOpen"
        :board="board"
        :objects="() => boardView?.allObjects() ?? []"
        :may-edit="can(right, 'edit_objects')"
        @insert="boardView?.insertFromFile($event)"
        @close="isFileOpen = false"
      />
      <ReportDialog
        v-if="reportedComment"
        :board="board.id"
        :reported="reportedComment"
        @close="reportedComment = null"
      />
      <ShareDialog
        v-if="isSharing"
        :board="board"
        :is-read-only="board.isVisit"
        :is-for-workshop="workshopState !== null && isWorkshop(workshopState)"
        @close="isSharing = false"
      />
      <BoardSettings
        v-if="areSettingsOpen"
        :board="board"
        :may-change="can(right, 'change_settings')"
        @change="change"
        @start="boardView?.changeStart($event)"
        @close="areSettingsOpen = false"
      />
    </template>
    <template v-else>
      <PageHeader />
      <main class="relative grid flex-1 place-items-center bg-canvas p-6">
        <BoardEnded
          v-if="board && hasLostAccess"
          reason="no_access"
          :owner="placeText.contact(board.place)"
          :is-visit="board.isVisit"
        />
        <div
          v-else-if="problem"
          role="alert"
          class="flex max-w-md flex-col items-center gap-4 text-center"
        >
          <h1 class="text-title">{{ problemText(problem) }}</h1>
          <div class="flex flex-wrap justify-center gap-2">
            <UButton v-if="!isLinkGuest" :label="text('common.toOverview')" to="/" />
            <AskForAccess v-if="isMissing && !isLinkGuest" :board="id" @look="lookAgain" />
            <UButton
              color="neutral"
              variant="outline"
              :label="text('common.retry')"
              @click="load"
            />
          </div>
        </div>
        <GiveReason
          v-else-if="closed"
          :board="closed.id"
          :name="closed.name"
          class="max-w-md"
          @given="load"
        />
        <p v-else role="status" class="late text-ink-soft">{{ text('board.loading') }}</p>
      </main>
    </template>
  </div>
</template>

<style scoped>
.print-hint {
  display: none;
}

@media print {
  .board-page > :not(.print-hint) {
    display: none;
  }

  .print-hint {
    display: block;
  }
}

/* What remains is the board, the slide and what tells how to go on. */
.full
  :deep([data-area]:not([data-area='canvas'], [data-area='presentation'], [data-area='notice'])) {
  display: none;
}
</style>
