<script setup lang="ts">
import type {
  Engine,
  EngineLabels,
  EngineState,
  Intent,
  ObjectTemplate,
  Pin,
  Tool,
  ToolKind,
} from '@zukumi/engine';
import {
  can,
  isGuest,
  isInRound,
  completePreferences,
  withContent,
  importedAuthor,
  type BoardDetails,
  type BoardObject,
  type DocumentView,
  type Id,
  type Incognito,
  type PeopleOnBoard,
  type ObjectOf,
  type Operation,
  type Point,
  type PreferencesPatch,
  type Rect,
  type RejectReason,
  type RoundInfo,
  type SearchQuery,
  type ShapeVariant,
  type Side,
  type Template,
  type ThreadAnchor,
  type ToolName,
  isAssignable,
  type Assignable,
} from '@zukumi/model';
import { announce, ChangeBundle } from '~/announce/announcer';
import { useGrid } from '~/arrange/use-grid';
import { useGridGrip } from '~/arrange/use-grid-grip';
import { useRoom } from '~/arrange/use-room';
import { textIn } from '~/outline/words';
import { describeChange, shortText } from '~/announce/describe-change';
import { loadBoardPeople, saveVisit } from '~/api/routes';
import { useAuthors } from '~/authors/use-authors';
import type { BoardAction, CommandContext } from '~/commands/command';
import { matchesChord, printingKey, savingKey } from '~/commands/key-chord';
import { isConnectable } from '~/connectors/connect-objects';
import { connectorBar, swappedTips } from '~/connectors/connector-bar';
import type BoardSearchType from '~/board-search/BoardSearch.vue';
import { useConnecting } from '~/connectors/use-connecting';
import { openBoard } from '~/connection/open-board';
import { isHoldingBack } from '~/connection/saved-objects';
import type { SessionState, TalkMessage, WorkshopMessage } from '~/connection/board-session';
import { growsDown, isLined } from '~/kinds/lined';
import { stackedNotes } from '~/kinds/stack/stacked-notes';
import { useFileDrop } from '~/media/use-file-drop';
import { usePictures } from '~/media/use-pictures';
import { useLaterParts } from '~/loading/use-later-parts';
import { waitForField } from '~/loading/waiting-field';
import { useCoveredHeight } from '~/look/use-covered-height';
import type { EarlyKeys } from '~/keyboard/early-keys';
import { focusArea, focusKind, isEmptyField, nextArea, shownAreas } from '~/keyboard/areas';
import { isMac } from '~/keyboard/platform';
import type { ExportPurpose, ExportStart } from '~/exporting/choices';
import { isExportOffered } from '~/exporting/offered';
import BoardLayout from '~/layout/BoardLayout.vue';
import { useHiding } from '~/layout/use-hiding';
import { KeyMute } from '~/keyboard/key-mute';
import { HeldKey } from '~/keyboard/held-key';
import { actionFor, holdsRoom, type KeySituation } from '~/keyboard/shortcuts';
import { ReleaseKey } from '~/keyboard/release-key';
import { SpaceKey } from '~/keyboard/space-key';
import { useAskAgain } from '~/loading/use-ask-again';
import { untilLoaded } from '~/loading/retry';
import AppIcon from '~/look/AppIcon.vue';
import { dismissNotice, dismissNotices, dismissTopic, showNotice } from '~/notice/notices';
import { UndoOffer } from '~/notice/undo-offer';
import { useNoticeRoom } from '~/notice/use-notice-room';
import { isOffered, type BuildingBlock } from '~/insert/building-blocks';
import { useInserting, withInsertionTools } from '~/insert/use-inserting';
import { isLinkGuest } from '~/joining/link-guest';
import { isFixed } from '~/selection/fixed';
import { foreignNotesToConfirm } from '~/selection/foreign-notes';
import type { BoardPlaces } from '~/selection/into-frame';
import { moveWithContent } from '~/selection/move';
import { offlineText } from '~/saving/offline-text';
import { rejectionReason } from '~/saving/rejection-reason';
import { closedPads, padBadges, personalPads, rowSize } from '~/notes/pads';
import { isWithin, withPlatesBelow, type LineRoom } from '~/selection/bar-place';
import type { Press } from '~/selection/click-origin';
import { ofKind } from '~/selection/properties';
import type SelectionBarType from '~/selection/SelectionBar.vue';
import { useAnchored } from '~/selection/use-anchored';
import { useLaterActions } from '~/selection/later-actions';
import { usePointerPlace } from '~/selection/pointer-place';
import { useArranging, type ArrangeMode } from '~/notes/use-arranging';
import { useReactions } from '~/notes/use-reactions';
import type { BoardHandle } from '~/follow/gathering';
import { OwnInput } from '~/follow/own-input';
import { framesInOrder, type Frame } from '~/frames/frame-order';
import { presentPersons } from '~/people/present';
import { areSameFigures, shownFigures, type Shown } from '~/people/shown-figures';
import { assignedCounts, type AssigningState } from '~/people/assigning';
import type { AssignableObject, Figures } from '~/people/use-figures';
import { NamedPeople } from '~/people/named-people';
import { usePersonName, useShortName } from '~/people/use-person-name';
import type { StoredHiddenNote } from '~/rounds/hidden-storage';
import { useSlideView } from '~/presentation/use-slide-view';
import type { RoundMoment } from '~/rounds/round-moment';
import type { LateOutcome } from '~/rounds/routes';
import { startPlaces } from '~/rounds/start-places';
import { isHiding, useOpenObjects } from '~/rounds/use-open-objects';
import { useRoundWriting } from '~/rounds/use-round-writing';
import { isInPlainView, rectOnCanvas, viewOfRect } from '~/rounds/visible-rect';
import { currentMe, ownKeys, refreshSessionEnd } from '~/session/session';
import { usePlaceText } from '~/teams/use-place-text';
import { suggestsLevel } from '~/settings/level-hint';
import { useReducedMotion } from '~/settings/motion';
import { openMySpace } from '~/settings/my-space';
import { gridFor } from '~/settings/snapping';
import { useBoardTemplates } from '~/templates/use-board-templates';
import BoardToolbar from '~/toolbar/BoardToolbar.vue';
import { presetNames, presets } from '~/toolbar/chosen-tools';
import { rememberChoice, type ToolChoice } from '~/toolbar/remember-choice';
import { templatesFrom, type ToolDefaults } from '~/toolbar/templates';
import { begunInTab } from '~/writing/begun-texts';
import { useWriting } from '~/writing/use-writing';
import type { ServerClock } from '~/workshop/server-clock';
import { withButtonsBelow } from '~/votes/place';
import { useBallot } from '~/votes/use-ballot';
import type { Voting } from '~/votes/use-voting';
import { offeredHiding } from '~/withheld/offered-hiding';
import { isOnPaper } from '~/writing/paper';
import type { BarWish } from '~/writing/text-field';
import ZoomBar from '~/zoom/ZoomBar.vue';
import { copyWhenReady } from '~/sharing/clipboard';
import { isFieldInUse, useEndNotice } from '~/connection/use-end-notice';
import { Desk, type PointerChoice } from './desk';
import { areaBeside } from './free-area';
import { loadEngineParts } from './engine-parts';
import { engineLabels } from './labels';
import { linkedObject, objectLink, openingOf } from './opening';
import { useBarFocus } from './use-bar-focus';
import { useObstacles } from './use-obstacles';
import { useOtherPointers } from './use-other-pointers';

const { part, partWith, partWithField, rarePart, loadAhead } = useLaterParts();
const withTexts = useAreaLoader();
// In the order in which people come to need them.
const loadLabelChoice = () => import('~/notes/LabelChoice.vue');
const loadReactionChoice = () => import('~/notes/ReactionChoice.vue');
const loadKindControls = () => import('~/kinds/KindControls.vue');
const loadLaneChoice = () => import('~/kinds/lanes/LaneChoice.vue');
/** Together with everything in it, so that no button moves once the bar is there. */
const SelectionBar = partWith(
  async () => {
    const [bar] = await Promise.all([
      import('~/selection/SelectionBar.vue'),
      loadLabelChoice(),
      loadReactionChoice(),
      loadKindControls(),
      loadLaneChoice(),
      objectActions.there,
    ]);
    return bar;
  },
  () => [LabelChoice, ReactionChoice, KindControls, LaneChoice],
);
const LabelChoice = part(loadLabelChoice);
const ReactionChoice = part(loadReactionChoice);
const KindControls = part(loadKindControls);
const LaneChoice = part(loadLaneChoice);
const ObjectMenu = part(() => import('~/selection/ObjectMenu.vue'));
const LineButtons = rarePart(() => import('~/kinds/LineButtons.vue'));
const ObjectInfoPanel = rarePart(() => import('~/selection/ObjectInfoPanel.vue'));
const AssignPanel = part(() => import('~/people/AssignPanel.vue'));
const TopicButtons = rarePart(() => import('~/kinds/mindmap_node/TopicButtons.vue'));
const RoundArea = rarePart(() => import('~/rounds/RoundArea.vue'));
const HiddenParts = part(withTexts(['hiding'], () => import('~/withheld/HiddenParts.vue')));
const VoteButtons = part(() => import('~/votes/VoteButtons.vue'));
const SlideShade = part(() => import('~/presentation/SlideShade.vue'));
const SlideSurface = part(() => import('~/presentation/SlideSurface.vue'));
const PictureStatus = part(() => import('~/media/PictureStatus.vue'));
const SeveralHint = part(() => import('~/selection/SeveralHint.vue'));
const HeldHint = part(() => import('~/people/HeldHint.vue'));
const BoardEnded = part(() => import('./BoardEnded.vue'));
const GridGrip = part(async () => {
  const [grip] = await Promise.all([import('~/arrange/GridGrip.vue'), loadEngineParts()]);
  return grip;
});
const GridBar = part(() => import('~/arrange/GridBar.vue'));
const RoomBar = part(() => import('~/arrange/RoomBar.vue'));
const FrameList = part(() => import('~/frames/FrameList.vue'));
const OutlinePanel = part(() => import('~/outline/OutlinePanel.vue'));
const MiniMap = part(async () => {
  const [map, { loadMinimap }] = await Promise.all([
    import('~/zoom/MiniMap.vue'),
    import('@zukumi/engine'),
  ]);
  await loadMinimap();
  return map;
});
const ConnectDialog = part(() => import('~/connectors/ConnectDialog.vue'));
const NextObjectMenu = part(() => import('~/connectors/NextObjectMenu.vue'));
const DealPanel = part(() => import('~/notes/DealPanel.vue'));
const SortPanel = part(() => import('~/notes/SortPanel.vue'));
const MeasuresPanel = part(() => import('~/selection/MeasuresPanel.vue'));
const ClearDialog = rarePart(() => import('~/clearing/ClearDialog.vue'));
const DeleteDialog = part(() => import('~/selection/DeleteDialog.vue'));
const CropDialog = part(() => import('~/kinds/image/CropDialog.vue'));
const ReportDialog = part(() => import('~/reports/ReportDialog.vue'));
const MoveDialog = part(() => import('~/selection/MoveDialog.vue'));
const ListPanel = partWithField(() => withInsertionTools(() => import('~/insert/ListPanel.vue')));
const CommandPalette = partWithField(
  withTexts(['settings'], () => import('~/palette/CommandPalette.vue')),
);
const BoardSearch = partWithField(() => import('~/board-search/BoardSearch.vue'));
const TemplateDialog = partWithField(
  withTexts(['templates'], () => import('~/templates/TemplateDialog.vue')),
);
const ClosingDialog = rarePart(
  withTexts(['exporting', 'history'], () => import('~/closing/ClosingDialog.vue')),
);
const ExportDialog = rarePart(
  withTexts(['exporting'], () => import('~/exporting/ExportDialog.vue')),
);
const AreaPicker = rarePart(withTexts(['exporting'], () => import('~/exporting/AreaPicker.vue')));
const ShortcutHelp = part(withTexts(['formatting'], () => import('~/keyboard/ShortcutHelp.vue')));
const TextBar = part(withTexts(['formatting'], () => import('~/writing/TextBar.vue')));
const WritingBar = part(withTexts(['formatting'], () => import('~/writing/WritingBar.vue')));
const UnsavedPanel = part(() => import('~/saving/UnsavedPanel.vue'));

const {
  board,
  clock,
  earlyKeys,
  voting,
  isResultShown,
  round,
  incognito,
  isModerating,
  phaseTools,
  leadsRound,
  mayStartRound,
  mayHide,
  addLate,
  votes,
  finishWorkshop,
  hasHistory,
  pins = [],
  mayComment = false,
  slide = null,
  isFull = false,
} = defineProps<{
  board: BoardDetails;
  clock: ServerClock;
  /** Pressed while the board was loading. */
  earlyKeys: EarlyKeys;
  voting: Voting;
  isResultShown: boolean;
  round: RoundMoment | null;
  /** While nobody may learn who works where, or who has written what. */
  incognito: Incognito | null;
  /** Whether the person is the one who moderates. */
  isModerating: boolean;
  /** What the present phase provides, `null` for everything. */
  phaseTools: readonly ToolName[] | null;
  /** Whether the person controls the workshop. */
  leadsRound: boolean;
  /** The same while there is no round. */
  mayStartRound: boolean;
  /** Whether the person may hide prepared contents from others. */
  mayHide: boolean;
  /** Shows a hidden note to everybody that came after the reveal. Says whether it worked. */
  addLate: (note: StoredHiddenNote) => Promise<LateOutcome | 'failed'>;
  /** Result of the last vote. */
  votes: ReadonlyMap<Id, number>;
  /** Answers whether the workshop has ended. */
  finishWorkshop: () => Promise<boolean>;
  /** Whether the server keeps earlier states of the board. */
  hasHistory: boolean;
  pins?: readonly Pin[];
  mayComment?: boolean;
  /** The frame to show as a slide. */
  slide?: Id | null;
  /** Only the slide, and nothing on it can be changed. */
  isFull?: boolean;
}>();
const emit = defineEmits<{
  /** From now on people can be put in charge on this board. */
  allowAssigning: [];
  /** The person has moved the view away from the slide. */
  strayed: [];
  turn: [step: 1 | -1];
  session: [state: SessionState];
  workshop: [message: WorkshopMessage];
  talk: [message: TalkMessage];
  comment: [anchor: ThreadAnchor];
  pin: [pin: Id];
  changed: [];
  failed: [error: unknown];
  start: [view: BoardDetails['startView']];
  /** The person wants to change what applies to everybody. */
  settings: [];
  /** The person wants to start a round. */
  hide: [];
}>();
const isUnsavedOpen = defineModel<boolean>('unsaved', { default: false });
const isHelpOpen = defineModel<boolean>('help', { default: false });
const exporting = defineModel<ExportPurpose | null>('exporting', { default: null });
/** The person is about to end the workshop. */
const isClosing = defineModel<boolean>('closing', { default: false });
defineSlots<{
  strip?(props: {
    /** Null while nobody may point with it. */
    laser: { readonly isOn: boolean; readonly toggle: () => void } | null;
  }): unknown;
  /** Beside the content, at most one at a time. */
  panel?(): unknown;
  /** Over the canvas, at a place that moves with the board. */
  card?(props: {
    tipOf: (anchor: ThreadAnchor) => Point | null;
    /** Not covered by a panel. */
    area: Rect;
  }): unknown;
}>();
const isPaletteOpen = shallowRef(false);
const isFrameListOpen = defineModel<boolean>('frameList', { default: false });
/** The whole board as a list beside the canvas. */
const isOutlineOpen = defineModel<boolean>('outline', { default: false });
/** Told to the page, which marks the button that leads there. */
const isSearchOpen = defineModel<boolean>('searching', { default: false });
const isMapOpen = shallowRef(false);

const zoomStep = 1.35;

const text = useText();
const personName = usePersonName();
const shortName = useShortName();
const placeText = usePlaceText();
const problemText = useProblemText();
const preferences = usePreferences();
const otherPointers = useOtherPointers();
const colorMode = useColorMode();

const host = useTemplateRef<HTMLElement>('host');
const page = useTemplateRef<HTMLElement>('page');
const toolbar = useTemplateRef<HTMLElement>('toolbar');
const zoomBar = useTemplateRef<HTMLElement>('zoomBar');
const strip = useTemplateRef<HTMLElement>('strip');
const several = useTemplateRef<HTMLElement>('several');
const panel = useTemplateRef<HTMLElement>('panel');
const writingBar = useTemplateRef<{
  readonly bar: HTMLElement | null;
  ask: (wish: BarWish) => void;
}>('writingBar');
/** On touch screens it covers the lower edge, together with the keyboard below it. */
const writingArea = computed(() => writingBar.value?.bar ?? null);
const {
  rects: obstacles,
  size: canvasSize,
  measure,
} = useObstacles(host, [toolbar, zoomBar, strip, several, panel, writingArea]);

const engineState = shallowRef<EngineState | null>(null);
const sessionState = shallowRef<SessionState | null>(null);
/** Counts changes of the document, because the view itself always is the same object. */
const revision = shallowRef(0);
const menu = shallowRef<Point | null>(null);
const isMoving = shallowRef(false);
/** What the person is about to report. */
const reported = shallowRef<Id | null>(null);
/** What is hidden from others. Everything about it loads later. */
const hiddenParts = useTemplateRef<{
  ask(object: Id): void;
  objectOf(object: Id): BoardObject | undefined;
}>('hiddenParts');
const hidingTurn = shallowRef(0);
/** Frames whose contents only this person and people with full access see. */
const ownHidden = shallowRef<ReadonlySet<Id>>(new Set());
/** What waits for an answer, because too many notes of others are among it. */
const deleting = shallowRef<{ readonly count: number; readonly objects: Id[] } | null>(null);
/** Where the numbers for the selected object are shown. */
const measuringAt = shallowRef<Point | null>(null);
/** The object somebody wants to know more about. */
const informing = shallowRef<{ readonly at: Point; readonly object: Id } | null>(null);
/** Objects the person wants to put somebody in charge of. */
const assigning = shallowRef<{ readonly at: Point; readonly objects: readonly Id[] } | null>(null);
/** Every click adds an object to the selection or takes it out. */
const isSelectingSeveral = shallowRef(false);
/** What the eraser takes, for as long as the board is open. */
const eraser = shallowRef<'whole' | 'part'>('whole');
/** From choosing the shape tool until a shape is chosen or the tool changes. */
const isShapePickerOpen = shallowRef(false);
let desk: Desk | null = null;

const defaults = computed(() => currentMe.value?.preferences.toolDefaults ?? null);
const level = computed(() => currentMe.value?.preferences.level ?? 'simple');
const wheel = computed(() => currentMe.value?.preferences.wheel ?? 'pan');
const notePaper = computed(() => currentMe.value?.preferences.notePaper ?? 'flat');
const isMotionReduced = useReducedMotion(() => currentMe.value?.preferences.motion ?? 'system');
const mayProtect = computed(() => can(sessionState.value?.right ?? board.right, 'protect'));
const hasRight = computed(() => can(sessionState.value?.right ?? board.right, 'edit_objects'));
/** The administration on a visit writes no hidden notes. */
const isWaiting = computed(() => board.isVisit && round !== null);
const { mayEdit } = useRoundWriting({
  moment: () => round,
  leads: () => leadsRound,
  hasRight: () => hasRight.value && !isWaiting.value,
  own: () => currentMe.value?.person.id ?? null,
  moveOn: (own) => {
    if (writing.moveOn(own)) showNotice({ text: text('rounds.openStays') });
  },
  isBusy: () => isBusy() || engineState.value?.tool !== 'select',
  chooseNote: () => {
    chooseTool('note', true);
  },
  letGoOfNote,
});
const openObjects = useOpenObjects({
  moment: () => round,
  tool: () => engineState.value?.tool ?? null,
  tell: () => {
    showNotice({ text: text('rounds.openObjects') });
  },
});
const { ended, postpone } = useEndNotice(
  () => {
    const connection = sessionState.value?.connection;
    return connection?.type === 'ended' ? connection.reason : null;
  },
  () => isFieldInUse(document),
);
watch(ended, (reason) => {
  // The session of a guest ends together with the access. Everybody else stays signed in.
  const isOver = reason === 'signed_out' || (reason === 'no_access' && isLinkGuest.value);
  // The end says more than the warning before it.
  if (isOver) dismissTopic('session');
});
const selected = computed<BoardObject[]>(() => {
  void revision.value;
  const view = desk?.session?.view;
  if (view === undefined) return [];
  return (engineState.value?.selection ?? []).flatMap((id) => view.get(id) ?? []);
});
/** A new object with every change, so that whatever depends on the board notices. */
const boardView = computed<DocumentView | null>(() => {
  void revision.value;
  const view = desk?.session?.view;
  if (view === undefined) return null;
  return { size: view.size, get: (id) => view.get(id), ids: () => view.ids() };
});
const isHidden = (object: Id): boolean => desk?.session?.isHidden(object) === true;
const apart = {
  has: isHidden,
  get takesNotes() {
    return isHiding(round);
  },
};
const others = computed<BoardObject[]>(() => {
  void revision.value;
  const view = desk?.session?.view;
  if (view === undefined) return [];
  const selection = engineState.value?.selection ?? [];
  const chosen = new Set(selection);
  // What others get must not depend on a note that only this person sees.
  const isOwn = selection.some(isHidden);
  return [...view.ids()]
    .filter((id) => !chosen.has(id) && (isOwn || !isHidden(id)))
    .flatMap((id) => view.get(id) ?? []);
});
const route = useRoute();
const router = useRouter();

async function copyLink(object: Id): Promise<void> {
  const address = objectLink(globalThis.location.origin, board.id, object);
  const isCopied = await copyWhenReady(Promise.resolve(address));
  showNotice({
    text: isCopied ? text('link.copied') : text('link.shown', { address }),
    stays: !isCopied,
    topic: 'address',
  });
}

/** After a reload the last visit counts again, not the link. */
function forgetLink(): void {
  if (linkedObject(route.hash) !== null) void router.replace({ hash: '' });
}

/** Links to this board work without loading it again. */
watch(
  () => route.hash,
  (hash) => {
    const linked = linkedObject(hash);
    if (linked === null || desk?.session === undefined || desk.session === null) return;
    desk.showLinked(linked);
    forgetLink();
  },
);

/** Side, size and habits of the toolbar. */
const arrangement = computed(() => currentMe.value?.preferences ?? completePreferences());
const snapping = computed(() => ({
  snapping: arrangement.value.snapping,
  grid: gridFor(arrangement.value.grid),
}));
/** Until the next phase, which may provide others. */
const showsAllTools = shallowRef(false);
watch(
  () => phaseTools?.join(),
  () => {
    showsAllTools.value = false;
  },
);
/** For experts, who have their own ones too. */
const toolsets = computed(() =>
  level.value === 'expert'
    ? [
        ...presetNames.map((name) => ({ name: text(`toolset.${name}`), tools: presets[name] })),
        ...arrangement.value.toolsets,
      ]
    : [],
);
const { isShown: isToolbarShown, hold: holdToolbar } = useHiding({
  hides: () => arrangement.value.toolbarHides && !matchMedia('(pointer: coarse)').matches,
  isNeeded: () => (engineState.value?.tool ?? 'select') !== 'select' || isShapePickerOpen.value,
  side: () => arrangement.value.toolbarSide,
  canvas: () => host.value?.getBoundingClientRect(),
});
const covered = useCoveredHeight();
watch(
  () => [
    arrangement.value.toolbarSide,
    arrangement.value.handedness,
    isToolbarShown.value,
    covered.value,
  ],
  async () => {
    await nextTick();
    measure();
  },
);

/** Incognito nothing on the board names a person. */
const authorDisplay = computed(() => (incognito === null ? board.authorDisplay : 'never'));
const authors = useAuthors({
  display: () => authorDisplay.value,
  shared: (id) => desk?.session?.view.get(id),
  load: async () => (await loadBoardPeople(board.id)).people,
  nameOf: personName,
  imported: () => text('people.imported'),
  failed: (error) => {
    showNotice({ text: problemText(error) });
  },
});

/** A new object only if something has changed, because the engine draws every note again then. */
const shownAuthors = computed(() => ({
  display: authorDisplay.value,
  names: new Map([...authors.names.value, [importedAuthor, text('people.imported')]]),
}));

const mute = new KeyMute();
const textBar = useTemplateRef<{ ask: (wish: BarWish) => void }>('textBar');
const barWish = shallowRef<BarWish | null>(null);
// The bars load with the first writing, and whoever is quicker does not have to ask again.
watch(
  [barWish, textBar, writingBar],
  ([wish, ...bars]) => {
    if (wish === null || bars.includes(null)) return;
    barWish.value = null;
    // Only one of them is shown, the other cannot take the focus.
    for (const bar of bars) bar?.ask(wish);
  },
  { flush: 'post' },
);
const writing = useWriting({
  parent: page,
  begun: begunInTab(currentMe.value?.person.id ?? '', board.id),
  earlyKeys,
  engineState,
  mayEdit,
  // An open menu would lose the focus to the field and close again.
  continuesChosen: computed(
    () =>
      !voting.isOpen.value &&
      menu.value === null &&
      measuringAt.value === null &&
      informing.value === null &&
      assigning.value === null,
  ),
  templates: () => templatesFrom(requiredDefaults()),
  nameOf: (object) => engineLabels(text, describing).describe(object),
  isFixed: (object) => isFixed(object, mayProtect.value),
  staysEmpty: ({ id, kind }) => kind === 'note' && isHiding(round) && !isHidden(id),
  divertedFromEmpty: () => {
    showNotice({ text: text('rounds.emptyStays') });
  },
  askAgain: useAskAgain('writing.notLoaded', 'writing.stillNotLoaded'),
  invited: () => {
    announce(text('board.invitation'));
  },
  interrupted: () => {
    mute.start(performance.now());
    desk?.engine.focus();
  },
  checked: (isDone) => {
    announce(text(isDone ? 'writing.ticked' : 'writing.unticked'));
  },
  asked: (wish) => {
    barWish.value = wish;
  },
  added: confirmChange,
});

const pictures = usePictures({
  board: board.id,
  person: currentMe.value?.person.id ?? '',
  canvasSize,
  sessionState,
  refused: (problem) => {
    showNotice({ text: text(`picture.refused.${problem}`) });
  },
  missing: (count) => {
    showNotice({ text: text('picture.missing', { count }) });
  },
  storageFailed: () => {
    showNotice({ text: text('picture.storage') });
  },
  askAgain: useAskAgain(),
});
const askAgain = useAskAgain();
const templates = useBoardTemplates({
  board: board.id,
  desk: () => desk,
  inserted: ({ name }, hasAgenda) => {
    undoOffer.show(text(hasAgenda ? 'insert.templateWithAgenda' : 'insert.templateDone', { name }));
  },
});
async function insertTemplate(template: Template): Promise<void> {
  await templates.insert(template);
  inserting.menu.value = null;
}
const inserting = useInserting({
  board: () => desk,
  templates: () => templatesFrom(requiredDefaults()),
  columnTitles: () => [text('kanban.todo'), text('kanban.doing'), text('kanban.finished')],
  chooseTool: (tool) => {
    act({ type: 'tool', tool });
  },
  choosePictures: pictures.choose,
  chooseTemplate: () => {
    templates.isOpen.value = true;
  },
  write: writeIn,
  keepTyped: (object) =>
    waitForField(text('common.loading'), 'keeps', () => writing.object.value === object),
  measureRoom: () => {
    measure();
    desk?.setObstacles(obstacles.value);
  },
  explainPad: () => {
    showNotice({ text: text('notes.pad.hint') });
  },
});
/** Only while the person looks at an empty board, never in the way of a tool or a panel. */
const hasOffers = computed(
  () =>
    mayEdit.value &&
    isUntouched.value &&
    engineState.value?.tool === 'select' &&
    inserting.menu.value === null &&
    inserting.list.value === null,
);
const assigningState = computed<AssigningState>(() => {
  if (incognito !== null) return 'unnamed';
  return board.allowsAssigning ? 'on' : 'off';
});
/** Whoever wonders why nothing has happened can change it at once, if they may. */
function explainAssigning(): void {
  const mayTurnOn = can(right.value, 'change_settings');
  const run = (): void => {
    emit('allowAssigning');
  };
  showNotice({
    text: text('assign.off'),
    ...(mayTurnOn && { action: { label: text('assign.turnOn'), run } }),
  });
}

/** Names on cards, which the board itself only knows as accounts. */
const peopleRevision = shallowRef(0);
const people = new NamedPeople({
  load: () => loadBoardPeople(board.id),
  // A new object, because the canvas compares.
  changed: () => {
    peopleRevision.value += 1;
    desk?.engine.update({ labels: { ...labels.value } });
  },
});
function nameOf(account: Id): string | null {
  const person = people.find(account);
  return person === null ? null : personName(person);
}
function shortNameOf(account: Id): string | null {
  const person = people.find(account);
  return person === null ? null : shortName(person, people.known);
}
async function loadNamedPeople(): Promise<PeopleOnBoard> {
  return incognito === null ? people.all() : { people: [], assignable: [] };
}
const cropped = shallowRef<ObjectOf<'image'> | null>(null);
/** Objects to be emptied, once the person agrees. */
const clearing = shallowRef<readonly Id[] | null>(null);
/** Before the object is turned. */
function heightOf(id: Id): number | undefined {
  const object = desk?.session?.view.get(id);
  return object && desk?.engine.sizeOf(object).height;
}
/** Until the first object is there, whoever puts it on the board. */
const isUntouched = computed(() => {
  void revision.value;
  return desk?.session?.isUntouched ?? false;
});

const movable = computed(() =>
  selected.value.filter((object) => !isFixed(object, mayProtect.value)),
);
const { isAnchored, holdsHidden } = useAnchored(boardView, mayProtect);
/** Without what holds something protected, which would go along. */
const placeable = computed(() => movable.value.filter((object) => !isAnchored(object)));
const grid = useGrid({ desk: () => desk, movable });
const gesture = (): EngineState['gesture'] => engineState.value?.gesture ?? 'none';
const gridGrip = useGridGrip({ desk: () => desk, gesture });
const room = useRoom({ desk: () => desk, gesture });

const pointerPlace = usePointerPlace(host, engineState);
const objectActions = useLaterActions({
  desk: () => desk,
  host,
  engineState,
  selected,
  mayEdit,
  mayProtect,
  showGrid: grid.start,
  showMeasures: () => {
    measuringAt.value = menu.value ?? menuPlace();
  },
  board: board.id,
  bringPictures: pictures.bring,
  placeToPaste: pointerPlace.current,
  copyLink: (object) => void copyLink(object),
  isHidden,
  hidesNotes: () => isHiding(round),
  report: (object) => {
    reported.value = object;
  },
  keepsInfo: computed(() => {
    const role = currentMe.value?.role;
    const mayKnow = role !== undefined && !isGuest(role) && !board.isVisit;
    return board.recordsChanges && incognito === null && mayKnow;
  }),
  showInfo: (object) => {
    informing.value = { at: menu.value ?? menuPlace(), object };
  },
  mayClear: computed(() => round === null && !board.isVisit),
  askToClear: (objects) => {
    writing.end();
    clearing.value = objects;
  },
  hiding: computed(() => offeredHiding(selected.value, { mayHide: mayHide, own: ownHidden.value })),
  askToHide: (object) => hiddenParts.value?.ask(object),
  own: computed(() => (incognito === null ? ownId.value : null)),
  isAssigning: computed(() => assigningState.value === 'on'),
  askWhoTakesCare: () => {
    askWhoTakesCare(menu.value ?? menuPlace());
  },
  remove,
  pasteText: inserting.paste,
  pasteFiles: (files, at) => {
    if (!isOffered('image')) return false;
    void pictures.add(files, at);
    return true;
  },
  clipboardRefused: () => {
    showNotice({ text: text('selection.clipboardRefused') });
  },
});

useFileDrop(
  host,
  () => isOffered('image') && mayEdit.value,
  (files, point) => void pictures.add(files, pointerPlace.boardPoint(point) ?? null),
);

const connecting = useConnecting({
  desk: () => desk,
  selected,
  mayEdit,
  templates: () => templatesFrom(requiredDefaults()),
  write: writing.write,
  isHidden,
});

const ballot = useBallot({
  voting,
  isResultShown: () => isResultShown,
  engineState,
  get: (id) => {
    void revision.value;
    return desk?.session?.view.get(id);
  },
  isWriting: () => writing.object.value !== null,
});
/** What descriptions need beyond the object itself. */
const describing = {
  personName: (account: Id) => (incognito === null ? nameOf(account) : null),
  shortName: (account: Id) => (incognito === null ? shortNameOf(account) : null),
  authorOf: authors.authorOf,
  notesOf: (stack: Id) => {
    const view = desk?.session?.view;
    return view === undefined ? [] : stackedNotes(stack, view);
  },
};
const labels = computed<EngineLabels>(() => {
  // Names are looked up later, and then every description changes.
  void authors.names.value;
  void incognito;
  const plain = engineLabels(text, describing);
  const { describe } = ballot;
  return { ...plain, describe: (object) => describe(plain.describe(object), object.id) };
});

/** The part of the canvas on which objects can be seen. */
const shownArea = computed<Rect>(() => {
  const { value: state } = engineState;
  return slideArea.value === null || state === null
    ? { ...canvasSize.value, x: 0, y: 0 }
    : rectOnCanvas(slideArea.value, state.view, canvasSize.value);
});
/** A preview shows the selected objects elsewhere. */
const isPreviewed = computed(
  () =>
    grid.columns.value !== null ||
    arranging.mode.value !== null ||
    placing.value?.isPreviewed.value === true,
);

/** Hidden during a gesture and while a tool waits, it would only be in the way. */
const barBounds = computed(() => {
  const state = engineState.value;
  if (state?.tool !== 'select' || state.gesture !== 'none' || writing.object.value !== null) {
    return null;
  }
  const bounds = state.selectionBounds;
  if (isPreviewed.value || bounds === null) return null;
  // Whoever selects with the keyboard may act on what lies elsewhere, but not on what a slide hides.
  const mayLieElsewhere = state.selectedBy !== 'pointer' && slideArea.value === null;
  if (!mayLieElsewhere && !isWithin(bounds, shownArea.value)) return null;
  if (mayEdit.value) return selected.value.length > 0 ? bounds : null;
  const [only, second] = selected.value;
  const isOneNote = only?.kind === 'note' && second === undefined;
  return isOneNote && canReact.value ? bounds : null;
});

/** Among more there is no gap for a bar, and looking for one would take too long. */
const mostParts = 50;
/** The selected objects on the canvas. Lines are left out, as most of the area around them is empty. */
function partsOfSelection(): readonly Rect[] {
  const state = engineState.value;
  if (state === null || state.selection.length > mostParts) return [];
  return selected.value
    .filter(({ kind }) => kind !== 'connector')
    .flatMap(({ id }) => desk?.engine.bounds(id) ?? [])
    .map((rect) => rectOnCanvas(rect, state.view, canvasSize.value));
}

/** The one selected object, if the person may change it. */
const selectedAlone = computed(() => {
  if (!mayEdit.value || engineState.value?.selection.length !== 1) return undefined;
  return movable.value[0];
});
const selectedLined = computed(() => (isLined(selectedAlone.value) ? selectedAlone.value : null));

/** On the canvas. A plain number, so that a new picture alone changes nothing. */
const badgeReach = computed(() => {
  const { selection = [], view } = engineState.value ?? {};
  const chosen = new Set(selection);
  const reaches = badges.value
    .filter(({ object }) => chosen.has(object))
    .map(({ object }) => desk?.engine.badgeReach(object) ?? 0);
  return Math.max(0, ...reaches) * (view?.zoom ?? 1);
});

const nothing: Rect = { x: 0, y: 0, width: 0, height: 0 };
/** Below the selection, for buttons and plates. A plain number: they depend on where the bar is. */
const barReach = computed(() => {
  const lined = selectedLined.value;
  const hasButtons = ballot.bounds.value !== null || (lined !== null && growsDown(lined));
  return (hasButtons ? withButtonsBelow(nothing) : withPlatesBelow(nothing, badgeReach.value))
    .height;
});

/** Beside what is selected, also while a pull on it changes the grid. */
const gripBounds = computed(() => {
  const { canFormGrid = false, selectionBounds = null } = engineState.value ?? {};
  const isCalm = ['none', 'grid'].includes(gesture());
  if (!canFormGrid || !isCalm || isPreviewed.value || selectionBounds === null) return null;
  return isWithin(selectionBounds, shownArea.value) ? selectionBounds : null;
});

/** Whoever still has votes to give needs nothing else right away, except for leading the workshop. */
const objectWithBar = shallowRef<Id | null>(null);
const showsVotesOnly = computed(
  () =>
    voting.isOpen.value &&
    voting.own.value?.isDone === false &&
    !leadsRound &&
    ballot.bounds.value !== null &&
    selected.value[0]?.id !== objectWithBar.value,
);

const selectedLine = computed<LineRoom | null>(() => {
  const [connector, second] = selected.value;
  const state = engineState.value;
  if (connector?.kind !== 'connector' || second !== undefined || state === null) return null;
  const { engine } = desk ?? {};
  const middle = engine?.middleOf(connector.id) ?? null;
  if (middle === null) return null;
  const { start, end } = connector.props;
  const ends = [start, end].flatMap(({ object, x, y }) =>
    object === null ? { x, y, width: 0, height: 0 } : (engine?.bounds(object) ?? []),
  );
  const onCanvas = (rect: Rect) => rectOnCanvas(rect, state.view, canvasSize.value);
  const { width = 0, height = 0 } = engine?.bounds(connector.id) ?? {};
  return { middle: onCanvas(middle), ends: ends.map(onCanvas), isUpright: height > width };
});

/** Where the pointer was used last. It moves with the board, as the selection does. */
const clickedAt = shallowRef<Point | null>(null);
const clicked = computed<Point | null>(() => {
  const state = engineState.value;
  if (clickedAt.value === null || state === null || state.selectedBy === 'keyboard') return null;
  return rectOnCanvas({ ...clickedAt.value, width: 0, height: 0 }, state.view, canvasSize.value);
});

const pressed = shallowRef<Press | null>(null);

/** Has to know before the canvas selects something. */
function rememberClick(event: PointerEvent): void {
  const { type, clientX, clientY } = event;
  if (type === 'pointerdown') pressed.value = event;
  clickedAt.value = pointerPlace.boardPoint({ x: clientX, y: clientY }) ?? null;
}

/** The object being written in, once it is on the board. */
const written = computed<BoardObject | null>(() => {
  void revision.value;
  const id = writing.object.value;
  return id === null ? null : (desk?.session?.view.get(id) ?? null);
});

const selectionBar = useTemplateRef<InstanceType<typeof SelectionBarType>>('selectionBar');
/** For what stands at the selection next to its bar. */
const obstaclesWithBar = computed(() =>
  selectionBar.value ? [...obstacles.value, selectionBar.value.rect] : obstacles.value,
);
useNoticeRoom({
  canvas: canvasSize,
  bars: obstacles,
  engineState,
  selectionBar: () => selectionBar.value?.rect ?? null,
  isWriting: () => written.value !== null,
});

/** The frame around it only says something to those who see it. */
watch(
  () => engineState.value?.chosenCaption ?? null,
  (field) => {
    const [connector] = selected.value;
    if (field === null || connector === undefined) return;
    announce(text('connector.caption.chosen', { text: textIn(connector, field) }));
  },
);

const bundle = new ChangeBundle((count) => {
  if (currentMe.value?.preferences.announceOthers === true)
    announce(text('done.others', { count }));
});

function confirmChange(operations: readonly Operation[]): void {
  const view = desk?.session?.view;
  if (desk === null || view === undefined) return;
  const change = describeChange(operations, view, (id) => desk?.engine.bounds(id) ?? null);
  switch (change.type) {
    case 'added': {
      const kind = text(`kind.${change.kind}`);
      announce(
        change.neighbour === null
          ? text('done.added', { kind })
          : text('done.addedNextTo', { kind, text: change.neighbour }),
      );
      break;
    }
    case 'several_added':
      announce(text('done.severalAdded', { count: change.count }));
      break;
    case 'deleted':
      undoOffer.show(text('done.deleted', { count: change.count }));
      break;
    case 'changed':
    case 'locked':
    case 'unlocked':
    case 'protected':
    case 'unprotected':
      announce(text(`done.${change.type}`, { count: change.count }));
      break;
  }
}

function isBusy(): boolean {
  return writing.object.value !== null || (engineState.value?.gesture ?? 'none') !== 'none';
}

const ownInput = new OwnInput();

function isActing(): boolean {
  return ownInput.isActing({
    isWriting: writing.object.value !== null,
    isDragging: (engineState.value?.gesture ?? 'none') !== 'none',
  });
}

function explainRejection(reason: RejectReason): void {
  showNotice({ text: text(rejectionReason(reason)) });
}

const startState = computed(() => {
  if (!can(sessionState.value?.right ?? board.right, 'change_settings')) return null;
  return board.startView === null ? 'unset' : 'set';
});

/** Everybody who comes for the first time begins there. */
function changeStart(what: 'set' | 'remove'): void {
  const before = board.startView;
  const view = what === 'set' ? (engineState.value?.view ?? null) : null;
  emit('start', view);
  showNotice({
    text: text(view === null ? 'done.startRemoved' : 'done.startSet'),
    action: {
      label: text('common.undo'),
      run: () => {
        emit('start', before);
      },
    },
  });
}

const undoOffer = new UndoOffer(() => text('common.undo'), undo);

function undo(): void {
  if (desk?.undo() === false) showNotice({ text: text('done.undoNothing') });
}

function redo(): void {
  if (desk?.redo() === false) showNotice({ text: text('done.redoNothing') });
}

function change(operations: Operation[]): void {
  desk?.perform(operations);
}

const loadStacks = untilLoaded(() => import('~/kinds/stack/stack-operations'), useAskAgain());

async function layOutStack(stack: Id): Promise<void> {
  const { layOut } = await loadStacks();
  const view = desk?.session?.view;
  if (desk === null || view === undefined) return;
  const { engine } = desk;
  const { notes, operations } = layOut(stack, view, (size, count) =>
    engine.gridPlaces(size, count),
  );
  desk.perform(operations, notes);
  engine.camera.include(notes);
}

function saveDefaults(toolDefaults: ToolDefaults): void {
  savePreference({ toolDefaults });
}

function savePreference(change: PreferencesPatch): void {
  preferences.change(change).catch((error: unknown) => {
    showNotice({ text: problemText(error) });
  });
}

/** The next object looks like the last one. */
function keepChoice(choice: ToolChoice): void {
  const current = currentMe.value?.preferences;
  const patch = current === undefined ? null : rememberChoice(current, choice);
  if (patch !== null) savePreference(patch);
}

function chooseShape(variant: ShapeVariant): void {
  const state = engineState.value;
  keepChoice({ tool: 'shape', look: { variant } });
  chooseTool('shape', state?.tool === 'shape' && state.toolKept);
  isShapePickerOpen.value = false;
  desk?.engine.focus();
}

function choosePen(pen: 'pen' | 'marker' | 'eraser'): void {
  if (pen === 'eraser') {
    chooseTool('eraser');
    return;
  }
  const current = requiredDefaults();
  if (current.stroke.tool !== pen) {
    saveDefaults({ ...current, stroke: { ...current.stroke, tool: pen } });
  }
  chooseTool('stroke');
}

function placeShape(variant: ShapeVariant): void {
  keepChoice({ tool: 'shape', look: { variant } });
  placeAtCenter('shape');
}

/** A tool needs the whole canvas, including the place of the writing field. */
function chooseTool(tool: Tool, keep = false): void {
  if (tool !== 'select') {
    writing.end();
    selectSeveral(false);
  }
  placing.value?.letGo();
  desk?.engine.setTool(tool, keep);
  isShapePickerOpen.value = tool === 'shape';
  inserting.menu.value = null;
}

/** Whoever clicks on a note after a phase for writing wants that note, for example to vote for it. */
function letGoOfNote(): void {
  if (engineState.value?.tool === 'note') chooseTool('select');
}

/** Nobody would see it without the pointer of the person. */
function chooseLaser(): void {
  if (incognito !== null) return;
  if (pointers.value.showOwn) chooseTool('laser');
  else {
    showNotice({
      text: text('laser.unseen'),
      action: {
        label: text('laser.showPointer'),
        run: () => {
          savePreference({ showOwnPointer: true });
        },
      },
    });
  }
}

function toggleLaser(): void {
  if (engineState.value?.tool === 'laser') chooseTool('select');
  else chooseLaser();
}

function chooseFromToolbar(tool: Tool, keep: boolean): void {
  if (tool === 'laser') chooseLaser();
  else chooseTool(tool, keep);
}

function toggleInserting(): void {
  const willOpen = inserting.menu.value === null;
  chooseTool('select');
  inserting.menu.value = willOpen ? 'blocks' : null;
}

function writeIn(object: BoardObject, field: string): void {
  writing.write({ type: 'write', object, field, draft: false, caret: 'end' });
}

function addAndWrite(operations: readonly Operation[], object: Id, field = 'text'): void {
  desk?.perform(operations, [object]);
  const created = desk?.session?.view.get(object);
  if (created !== undefined) writeIn(created, field);
}

function selectSeveral(on: boolean): void {
  if (on) chooseTool('select');
  isSelectingSeveral.value = on;
  desk?.engine.run({ type: 'multi_select', on });
}

function endSeveral(): void {
  selectSeveral(false);
  desk?.engine.focus();
}

function cancelTool(): void {
  chooseTool('select');
  desk?.engine.focus();
}

function placeAtCenter(kind: ToolKind): void {
  if (kind === 'connector') {
    chooseTool('select');
    connecting.connect();
    return;
  }
  chooseTool(kind);
  desk?.engine.run({ type: 'place_at_center' });
  isShapePickerOpen.value = false;
}

function dragFromToolbar(template: ObjectTemplate, event: PointerEvent): void {
  writing.end();
  desk?.engine.beginPlacing(template, event);
  isShapePickerOpen.value = false;
  if (template.kind !== 'shape') return;
  keepChoice({ tool: 'shape', look: { variant: template.props.variant } });
}

/** During a round new places would show who has written what. */
const arranging = useArranging({
  board: () => desk,
  movable,
  mayEdit: () => mayEdit.value && round === null,
});
const right = computed(() => sessionState.value?.right ?? board.right);
const canReact = computed(() => can(right.value, 'react') && incognito === null);
const reactions = useReactions(board.id, (error) => {
  showNotice({ text: problemText(error) });
});
/** Everybody who is here, the own person first. */
const presentPeople = computed(() => {
  const own = currentMe.value?.person;
  if (own === undefined) return [];
  return [own, ...presentPersons(sessionState.value?.people ?? [], own.id)];
});
/** Who stands on the board, pale while they are away. */
const figures = computed<Shown>((before = new Map()) => {
  void peopleRevision.value;
  const view = boardView.value;
  if (view === null) return before;
  if (incognito !== null) return new Map();
  const shown = shownFigures(view, presentPeople.value, (account) => people.find(account), {
    name: personName,
    away: text('board.describe.away'),
  });
  return areSameFigures(before, shown) ? before : shown;
});
watch(figures, (shown) => desk?.engine.update({ figures: shown }));
/** `null` until the code for it has loaded, which is as early as that of the panel for it. */
const placing = shallowRef<Figures | null>(null);
const scope = getCurrentScope();
const loadFigures = untilLoaded(async () => {
  const [figures] = await Promise.all([import('~/people/use-figures'), loadEngineParts()]);
  return figures;
}, useAskAgain());

async function prepareFigures(): Promise<void> {
  const { useFigures } = await loadFigures();
  placing.value =
    scope?.run(() =>
      useFigures({
        board: () => desk,
        host,
        mayEdit: () => mayEdit.value,
        assigning: () => assigningState.value,
        refuse: explainAssigning,
        chosen: () => movable.value,
        isFixed: (object) => isFixed(object, mayProtect.value),
      }),
    ) ?? null;
}
/** The one note or card somebody could take care of. */
const assignable = computed<AssignableObject | null>(() => {
  if (assigningState.value === 'unnamed') return null;
  const [only, second] = movable.value;
  if (second !== undefined || only === undefined || !isAssignable(only)) return null;
  const { assignee } = only.props;
  // Then there is only somebody to take off.
  if (assigningState.value === 'off' && assignee === null) return null;
  const name = shortText(only) || text(`kind.${only.kind}`);
  return { id: only.id, name, assignee };
});
/** What the open menu is about. Others may delete it meanwhile. */
const assigned = computed<readonly Assignable[]>(() => {
  void revision.value;
  const view = desk?.session?.view;
  const objects = assigning.value?.objects.flatMap((id) => view?.get(id) ?? []) ?? [];
  const isOffered = assigningState.value === 'on' && mayEdit.value;
  return isOffered ? objects.filter((each) => isAssignable(each)) : [];
});

/** How much each person takes care of, null while nobody can be put in charge. */
const counts = computed(() => {
  void revision.value;
  const isOffered = assigningState.value === 'on' && boardView.value !== null;
  return isOffered ? assignedCounts(boardView.value) : null;
});
/** Whom every click on a note gives it to. */
const heldPerson = computed(() => {
  void peopleRevision.value;
  const held = placing.value?.held.value ?? null;
  return held === null ? null : { name: held === ownId.value ? null : nameOf(held) };
});
watch(
  () => mayEdit.value && assigningState.value === 'on',
  (isAllowed) => {
    if (!isAllowed) placing.value?.letGo();
  },
);

function hold(person: Id): void {
  chooseTool('select');
  placing.value?.hold(person);
}

function letGo(): void {
  placing.value?.letGo();
  desk?.engine.focus();
}

function askWhoTakesCare(at: Point): void {
  const objects = movable.value
    .filter((object) => isAssignable(object) && !isHidden(object.id))
    .map(({ id }) => id);
  if (objects.length > 0) assigning.value = { at, objects };
}

function endAssigning(): void {
  assigning.value = null;
  returnFocus();
}

/** The person pulls the name off, and the figure follows the pointer from now on. */
function takeOff({ object, pointer, at }: Extract<Intent, { type: 'take_assignee' }>): void {
  const box = host.value?.getBoundingClientRect();
  if (box === undefined) return;
  placing.value?.dragOff(object, {
    pointerId: pointer,
    clientX: box.x + at.x,
    clientY: box.y + at.y,
  });
}

const frames = computed(() => {
  void revision.value;
  const view = desk?.session?.view;
  if (view === undefined) return [];
  return [...view.ids()].flatMap((id) => {
    const object = view.get(id);
    return object?.kind === 'frame' && !isFixed(object, mayProtect.value) ? [object] : [];
  });
});
/** Frames the selected objects can be put into, which are neither among them nor within them. */
const goals = computed(() => {
  const view = desk?.session?.view;
  if (view === undefined) return [];
  const moved = withContent(engineState.value?.selection ?? [], view);
  return framesInOrder(frames.value).filter(({ id }) => !moved.has(id));
});
/** Also of people who have left. Loaded once somebody sorts notes. */
const writers = shallowRef<ReadonlyMap<Id, string>>(new Map());

function arrange(mode: ArrangeMode): void {
  chooseTool('select');
  arranging.open(mode);
  if (mode !== 'sort') return;
  loadBoardPeople(board.id)
    .then(({ people }) => {
      writers.value = new Map(people.map((person) => [person.id, personName(person)]));
    })
    .catch((error: unknown) => {
      showNotice({ text: problemText(error) });
    });
}

function isInView(object: Id): boolean {
  const [rect, view] = [desk?.engine.bounds(object), engineState.value?.view];
  if (!rect || view === undefined) return false;
  return isInPlainView(
    rectOnCanvas(rect, view, canvasSize.value),
    canvasSize.value,
    obstacles.value,
  );
}

/** Whoever moderates sees at once what everybody has written, unless that would interrupt them. */
function showRevealed(changed: ReadonlySet<Id>): void {
  const notes = [...changed].filter((id) => desk?.session?.view.get(id)?.kind === 'note');
  if (notes.length === 0) return;
  const show = (): void => {
    if (!notes.every(isInView)) desk?.engine.camera.include(notes);
  };
  // What belongs to a selection would cover some of the notes.
  if (!isActing()) desk?.engine.select([]);
  if (isModerating && !isActing()) show();
  else {
    showNotice({
      text: text('rounds.shown', { count: notes.length }),
      action: { label: text('rounds.show'), run: show },
    });
  }
}

/**
 * Offers to sort the notes of a round: those in its area, or on the whole board what it has shown.
 * After a reload nothing tells these apart, so it takes all notes.
 */
function sortRound(area: RoundInfo['area']): void {
  const session = desk?.session ?? null;
  if (session === null) return;
  if (area.type !== 'board') {
    sortArea(area.rect);
    return;
  }
  const { view, revealed } = session;
  const isNote = (id: Id): boolean => view.get(id)?.kind === 'note';
  const shown = [...revealed].filter(isNote);
  sortNotes(shown.length > 0 ? shown : [...view.ids()].filter(isNote));
}

/** Selects the notes in a part of the board and offers to sort them. */
function sortArea(area: Rect): void {
  const view = desk?.session?.view;
  if (desk === null || view === undefined) return;
  const { engine } = desk;
  const isInside = (id: Id): boolean => {
    const bounds = engine.bounds(id);
    if (view.get(id)?.kind !== 'note' || bounds === null) return false;
    const [x, y] = [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2];
    return x >= area.x && y >= area.y && x <= area.x + area.width && y <= area.y + area.height;
  };
  sortNotes([...view.ids()].filter(isInside));
}

function sortNotes(notes: readonly Id[]): void {
  desk?.engine.select(notes);
  // The selection reaches the page with the next picture.
  requestAnimationFrame(() => {
    if (arranging.canArrange.value) arrange('sort');
  });
}

const ownId = computed(() => currentMe.value?.person.id ?? '');
/** Pads the person can take nothing from right now. */
const closed = computed<ReadonlySet<Id>>((before = new Set()) => {
  if (boardView.value === null) return before;
  const pads = closedPads(boardView.value, ownId.value, incognito !== null);
  // Most changes of the board have nothing to do with pads.
  return pads.symmetricDifference(before).size === 0 ? before : pads;
});
watch(closed, (pads) => desk?.engine.update({ closedPads: pads }));
const padSigns = computed(() => {
  void peopleRevision.value;
  // A name at a pad would be one on the board.
  if (boardView.value === null || incognito !== null) return [];
  return padBadges(boardView.value, ownId.value, nameOf);
});

/** Puts one pad like the selected one on free space for everybody who is here. */
function sharePad(pad: BoardObject): void {
  const view = desk?.session?.view;
  if (desk === null || view === undefined || pad.kind !== 'pad') return;
  const present = presentPeople.value;
  const corner = desk.engine.freePlace(rowSize(pad, present.length));
  const operations = personalPads(pad, present, corner, view, () => crypto.randomUUID());
  const created = operations.map(({ object }) => object);
  desk.perform(operations, created);
  desk.engine.camera.include(created);
}

/** Everything that stands at the corners of objects. */
const badges = computed(() => [
  ...padSigns.value,
  ...reactions.badges.value,
  ...ballot.badges.value,
]);
watch(badges, (shown) => desk?.engine.setBadges(shown));

const commandContext = computed<CommandContext>(() => ({
  mayEdit: mayEdit.value,
  mayComment,
  mayExport: isExportOffered(right.value, board),
  canPoint: incognito === null,
  hasSelection: selected.value.length > 0,
  hasMovable: movable.value.length > 0,
  canConnect: connecting.canConnect.value,
  canFollow: connecting.canFollow.value,
  canArrange: arranging.canArrange.value,
  canStartRound: mayStartRound,
  showsPointers: otherPointers.areShown.value,
  offered: objectActions.offered.value,
  idle: objectActions.idle.value,
}));

/** Shows where the objects are now, because a position may lie far away. */
function moveBy(offset: Point): void {
  const places = boardPlaces();
  if (places === null) return;
  showMoved(
    moveWithContent(placeable.value, offset, places.view, (id) => places.boundsOf(id)?.height),
  );
}

async function moveIntoFrame(frame: Frame, area: Rect): Promise<void> {
  const { moveInto } = await import('~/selection/into-frame');
  const places = boardPlaces(placeable.value.some(({ id }) => isHidden(id)));
  if (places !== null) showMoved(moveInto(frame, placeable.value, area, places));
}

function showMoved(operations: Operation[]): void {
  const [first] = placeable.value;
  if (first === undefined) return;
  change(operations);
  desk?.engine.camera.ensureVisible(first.id);
}

/** For own hidden notes nothing else may change, and for everything else they do not count. */
function boardPlaces(areForHidden = false): BoardPlaces | null {
  const view = desk?.session?.view;
  if (view === undefined) return null;
  return {
    view,
    boundsOf: (id) => desk?.engine.bounds(id) ?? null,
    isFixed: (object) => areForHidden || isFixed(object, mayProtect.value),
    isUnseen: (id) => !areForHidden && isHidden(id),
  };
}

function endMoving(): void {
  isMoving.value = false;
  if (isActingInOutline) returnFocus();
}

/** To where the person has been acting. */
function returnFocus(): void {
  if (isActingInOutline && outlinePanel.value !== null) outlinePanel.value.focus();
  else desk?.engine.focus();
}

/** Says why something stays where it is, as nothing would happen otherwise. */
function explainAnchored(objects: readonly BoardObject[] = movable.value): void {
  const holders = objects.filter(isAnchored);
  if (holders.length === 0) return;
  const isHeldByHidden = holders.some(holdsHidden);
  showNotice({ text: text(isHeldByHidden ? 'selection.holdsHidden' : 'selection.holdsProtected') });
}

function remove(objects?: readonly BoardObject[]): void {
  explainAnchored(objects);
  desk?.engine.run({ type: 'delete' });
}

/** Asks if too many notes of others would go with it. */
function mayDelete(objects: readonly BoardObject[]): boolean {
  const count = foreignNotesToConfirm(objects, currentMe.value?.person.id ?? null);
  if (count === null) return true;
  deleting.value = { count, objects: objects.map(({ id }) => id) };
  return false;
}

function endDeleting(isConfirmed: boolean): void {
  const objects = deleting.value?.objects ?? [];
  deleting.value = null;
  if (isConfirmed) desk?.delete(objects);
  else desk?.engine.select(objects);
  returnFocus();
}

function openMenu({ at }: Extract<Intent, { type: 'menu' }>): void {
  isActingInOutline = false;
  menu.value = at;
}

/** The menu has no button of its own that could take the focus back. */
function closeMenu(): void {
  menu.value = null;

  // What was chosen may have opened a text, which has the focus by now.
  const leadsOn = [measuringAt.value, assigning.value, informing.value].some((it) => it !== null);
  if (writing.object.value === null && !leadsOn) returnFocus();
}

/** Offline, nobody knows how long it takes. */
const areChangesOnTheirWay = computed(() => {
  const state = sessionState.value;
  return state !== null && state.status !== 'saved' && state.status !== 'offline';
});

function endInforming(): void {
  informing.value = null;
  returnFocus();
}

const measured = computed(() => {
  const [object] = movable.value;
  const outer = object === undefined ? null : (desk?.engine.bounds(object.id) ?? null);
  return measuringAt.value === null || object === undefined || outer === null
    ? null
    : { at: measuringAt.value, object, outer };
});

function endMeasuring(): void {
  measuringAt.value = null;
  returnFocus();
}

/** The menu is about the object in focus as long as nothing is selected. */
function selectFocused(): void {
  const { focus = null, selection = [] } = engineState.value ?? {};
  // A focus that has just moved is known to the page before the canvas has reported it.
  const focused = document.activeElement?.getAttribute('data-object') ?? focus;
  if (focused !== null && selection.length === 0) desk?.engine.select([focused]);
}

/** Where a menu opened with the keyboard appears. */
function menuPlace(): Point {
  const bounds = engineState.value?.selectionBounds;
  if (bounds !== null && bounds !== undefined)
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  return { x: canvasSize.value.width / 2, y: canvasSize.value.height / 2 };
}

/** The step of the person counts for objects, the view moves by its own. */
function nudge({ type, dx, dy }: Extract<BoardAction, { type: 'nudge' }>): void {
  const step = selected.value.length > 0 ? (currentMe.value?.preferences.nudgeStep ?? 1) : 1;
  desk?.engine.run({ type, dx: dx * step, dy: dy * step });
}

function follow(side: Side): void {
  if (!connecting.canFollow.value) return;
  writing.end();
  connecting.follow(side);
}

function act(action: BoardAction): void {
  // The menu may have been opened from the list.
  if (menu.value === null) isActingInOutline = false;
  const engine = desk?.engine;
  if (engine === undefined) return;
  switch (action.type) {
    case 'tool':
      if (action.tool === 'comment') commentOrChoose();
      else if (action.tool === 'laser') toggleLaser();
      else if (mayEdit.value || action.tool === 'select' || action.tool === 'hand') {
        if (action.tool === 'stroke') choosePen('pen');
        else chooseTool(action.tool);
      }
      break;
    case 'shape':
      if (mayEdit.value) chooseShape(action.variant);
      break;
    case 'pen':
      if (mayEdit.value) choosePen(action.pen);
      break;
    case 'nudge':
      nudge(action);
      break;
    case 'follow':
      follow(action.side);
      break;
    case 'undo':
      undo();
      break;
    case 'redo':
      redo();
      break;
    case 'open':
      if (engineState.value?.tool === 'comment') commentHere();
      else if (engineState.value?.tool === 'room') act({ type: 'make_room' });
      else engine.run({ type: 'open_focused' });
      break;
    case 'cancel':
      // Whoever takes back writing before the field has opened keeps the object selected.
      if (writing.takeBack()) break;
      if (isSearchOpen.value) {
        closeSearch();
        break;
      }
      if (heldPerson.value !== null) letGo();
      else if (isSelectingSeveral.value && engineState.value?.gesture === 'none')
        selectSeveral(false);
      else engine.run({ type: 'cancel' });
      break;
    case 'delete':
      remove();
      break;
    case 'reverse': {
      const bar = connectorBar(ofKind(movable.value, 'connector'));
      if (mayEdit.value && bar.canSwap) {
        objectActions.act('reverse');
        keepChoice({ tool: 'connector', look: swappedTips(bar) });
      }
      break;
    }
    case 'select_all':
    case 'focus_next':
    case 'focus_previous':
      engine.run({ type: action.type });
      break;
    case 'menu':
      selectFocused();
      menu.value = menuPlace();
      break;
    case 'zoom_in':
      engine.camera.zoomBy(zoomStep);
      break;
    case 'zoom_out':
      engine.camera.zoomBy(1 / zoomStep);
      break;
    case 'zoom_reset':
      engine.camera.resetZoom();
      break;
    case 'show_all':
      engine.camera.show('all');
      break;
    case 'show_selection':
      engine.camera.show('selection');
      break;
    case 'move':
      explainAnchored();
      isMoving.value = placeable.value.length > 0;
      break;
    case 'connect':
      connecting.connect();
      break;
    case 'make_room':
      if (!mayEdit.value) break;
      chooseTool('select');
      room.start();
      break;
    case 'sort':
    case 'deal':
      if (arranging.canArrange.value) arrange(action.type);
      break;
    case 'templates':
      templates.isOpen.value = true;
      break;
    case 'hidden_writing':
      emit('hide');
      break;
    case 'frames':
      isFrameListOpen.value = !isFrameListOpen.value;
      break;
    case 'outline':
      isOutlineOpen.value = !isOutlineOpen.value;
      break;
    case 'map':
      isMapOpen.value = !isMapOpen.value;
      break;
    case 'export':
      openExport('save', 'selection');
      break;
    case 'print':
      openExport('print', 'selection');
      break;
    case 'pointers':
      otherPointers.toggle();
      break;
    case 'several':
      selectSeveral(!isSelectingSeveral.value);
      break;
    case 'help':
      isHelpOpen.value = true;
      break;
    case 'palette':
      isPaletteOpen.value = true;
      break;
    case 'search':
      openSearch();
      break;
    case 'next_area':
      break;
    default:
      objectActions.act(action.type);
  }
}

/** The menu of the board opens the dialog from outside, and then means the board. */
const exportStart = shallowRef<ExportStart>('board');
/** While the person draws a box on the board, the dialog makes way. */
const isDrawingArea = shallowRef(false);
const exportArea = shallowRef<Rect | null>(null);
const isAreaOpen = computed(
  () => exporting.value !== null && isDrawingArea.value && commandContext.value.mayExport,
);

function openExport(purpose: ExportPurpose, start: ExportStart): void {
  if (!commandContext.value.mayExport) {
    showNotice({ text: text(purpose === 'save' ? 'board.exportRefused' : 'board.printRefused') });
    return;
  }
  // What is being written goes into the file as well.
  writing.end();
  exportStart.value = start;
  exporting.value = purpose;
}

/** Back to the dialog as it was, with or without a box. */
function endDrawing(area: Rect | null): void {
  isDrawingArea.value = false;
  exportArea.value = area;
  exportStart.value = 'last';
}

function endExport(): void {
  exporting.value = null;
  exportStart.value = 'board';
  exportArea.value = null;
}

function leaveForSettings(): void {
  endExport();
  emit('settings');
}

function attachMap(canvas: HTMLCanvasElement): () => void {
  return desk?.engine.attachMinimap(canvas) ?? (() => undefined);
}

function showFrame(frame: Id): void {
  desk?.engine.camera.show([frame]);
  desk?.engine.select([frame]);
}

function closeFrameList(): void {
  isFrameListOpen.value = false;
  desk?.engine.focus();
}

// List

const outlinePanel = useTemplateRef<InstanceType<typeof OutlinePanel>>('outlinePanel');
/** What was opened from the list leads back to it. */
let isActingInOutline = false;

function actInOutline(action: BoardAction): void {
  act(action);
  isActingInOutline = true;
  // A comment begins with the focus on the canvas, but closing it leads back to where it is now.
  if (action.type === 'tool') returnFocus();
}

function selectInOutline(objects: Id[]): void {
  writing.end();
  desk?.engine.select(objects);
  const last = objects.at(-1);
  if (last !== undefined) desk?.engine.camera.ensureVisible(last);
}

/** What can be seen on the board now, which during a presentation is only the slide. */
const visibleOrder = computed<readonly Id[]>(() => {
  void revision.value;
  void slide;
  return desk?.engine.readingOrder() ?? [];
});

/** Puts a new object into the frame, or on free space without one, and opens its text. */
async function addInOutline(
  kind: 'note' | 'text' | 'shape' | 'frame',
  holder: Id | null,
): Promise<void> {
  const [{ creationIn }, { creationOf }] = await Promise.all([
    import('~/selection/into-frame'),
    import('~/insert/object-creation'),
  ]);
  const places = boardPlaces(kind === 'note' && isHiding(round));
  if (desk === null || places === null || !mayEdit.value) return;
  const { engine } = desk;
  const template = templatesFrom(requiredDefaults())[kind];
  const id = crypto.randomUUID();
  const frame = holder === null ? undefined : places.view.get(holder);
  desk.perform(
    frame?.kind === 'frame' && kind !== 'frame'
      ? creationIn(frame, template, id, places)
      : [
          creationOf(
            template,
            id,
            places.view,
            (size) => engine.freePlace(size, kind),
            (object) => engine.sizeOf(object),
          ),
        ],
    [id],
  );
  engine.camera.ensureVisible(id);
  await outlinePanel.value?.write(id);
}

/** Without a canvas the list is all there is. */
watch(
  () => engineState.value?.graphics === 'unavailable',
  (isMissing) => {
    if (isMissing) isOutlineOpen.value = true;
  },
);

// Search

const boardSearch = useTemplateRef<InstanceType<typeof BoardSearchType>>('boardSearch');
const lastQuery = shallowRef<SearchQuery | null>(null);
/** Paused during a round, because nothing can be secured beforehand while notes are hidden. */
/** Keeps a version before, which the administration may not do for a reason. */
const mayReplace = computed(() => mayEdit.value && round === null && !board.isVisit);

function describeFound(object: BoardObject): string {
  return engineLabels(text, { ...describing, authorOf: () => null }).describe(object);
}

/** Where the round takes place, `null` also for the whole board. */
const roundRect = computed(() => {
  const area = round?.round.area;
  return area === undefined || area.type === 'board' ? null : area.rect;
});

/** What is open there stays as it is until everybody sees the notes of the round. */
function isInCurrentRound(object: BoardObject): boolean {
  const view = desk?.session?.view;
  if (round === null || view === undefined) return false;
  const { area } = round.round;
  if (area.type === 'board') return false;
  const frame = area.type === 'frame' ? area.frame : null;
  return object.id === frame || isInRound({ rect: area.rect, frame }, object, (id) => view.get(id));
}

/** Whether the server would refuse a change of the object. */
function wouldBeRefused(object: BoardObject): boolean {
  return (object.props.protected && !mayProtect.value) || isInCurrentRound(object);
}

function openSearch(): void {
  writing.end();
  inserting.closeList();
  arranging.close();
  isSearchOpen.value = true;
  boardSearch.value?.focus();
}

function closeSearch(): void {
  if (boardSearch.value === null) isSearchOpen.value = false;
  else boardSearch.value.close();
}

function toggleSearch(): void {
  if (isSearchOpen.value) closeSearch();
  else openSearch();
}

// Only one panel is open at a time.
watch(
  () => inserting.list.value !== null || arranging.mode.value !== null,
  (isTaken) => {
    if (isTaken) isSearchOpen.value = false;
  },
);

// Comments

/** With one object selected it is clear what the comment is about. */
function commentOrChoose(): void {
  if (!mayComment) return;
  if (selected.value.length === 1) commentHere();
  else chooseTool('comment');
}

/** Without a pointer: at the selected object, else the one in focus, else in the middle. */
function commentHere(): void {
  const state = engineState.value;
  if (state === null) return;
  const object = state.selection.length === 1 ? state.selection[0] : state.focus;
  cancelTool();
  emit(
    'comment',
    object === undefined || object === null
      ? { type: 'point', at: state.view.center }
      : { type: 'object', object },
  );
}

/** Where the pin of a comment points to, in pixels within the canvas. */
function tipOf(anchor: ThreadAnchor): Point | null {
  void revision.value;
  const view = engineState.value?.view;
  const rect = anchor.type === 'object' ? (desk?.engine.bounds(anchor.object) ?? null) : null;
  const corner = rect === null ? null : { x: rect.x + rect.width, y: rect.y };
  const at = anchor.type === 'point' ? anchor.at : corner;
  if (view === undefined || at === null) return null;
  const { width, height } = canvasSize.value;
  return {
    x: width / 2 + (at.x - view.center.x) * view.zoom,
    y: height / 2 + (at.y - view.center.y) * view.zoom,
  };
}

function reveal(anchor: ThreadAnchor): void {
  desk?.engine.camera.ensureVisible(
    anchor.type === 'object' ? anchor.object : { ...anchor.at, width: 0, height: 0 },
  );
}

const freeArea = computed(() => {
  // Measured again whenever something that covers the canvas changes.
  void obstacles.value;
  const frame = host.value?.getBoundingClientRect();
  const box = panel.value?.getBoundingClientRect();
  const isKnown = frame !== undefined && box !== undefined;
  return areaBeside(
    canvasSize.value,
    isKnown
      ? { x: box.x - frame.x, y: box.y - frame.y, width: box.width, height: box.height }
      : null,
  );
});

const barFocus = useBarFocus(() => {
  // Whoever is writing goes on where the caret was.
  if (writing.object.value !== null) {
    writing.refocus();
    return;
  }
  desk?.engine.focus();
  writing.resume();
});

function holdBar(): void {
  holdToolbar(true);
  barFocus.onFocusin();
}

function closeTemplates(): void {
  templates.isOpen.value = false;
  desk?.engine.focus();
}

function closePalette(): void {
  isPaletteOpen.value = false;
  desk?.engine.focus();
}

async function actFromPalette(action: BoardAction): Promise<void> {
  closePalette();
  await nextTick();
  act(action);
}

async function insertFromPalette(block: BuildingBlock): Promise<void> {
  closePalette();
  await nextTick();
  inserting.insert(block);
}

/** Suggests a higher level once, when somebody keeps looking behind "More". */
function noticeMoreUsed(): void {
  if (!suggestsLevel(currentMe.value?.preferences.levelHintShown ?? true, localStorage)) return;
  savePreference({ levelHintShown: true });
  showNotice({
    text: text('levelHint.text'),
    action: {
      label: text('levelHint.show'),
      run: () => {
        openMySpace();
      },
    },
  });
}

const releaseKey = new ReleaseKey();
const roomKey = new HeldKey((on) => {
  desk?.engine.run({ type: 'hold_room', on });
});
let hasDraggedWithSpace = false;
const space = new SpaceKey({
  hold: (on) => {
    hasDraggedWithSpace = false;
    desk?.engine.run({ type: 'hold_hand', on });
  },
  tap: (extend) => {
    desk?.engine.run({ type: extend ? 'extend_focused' : 'toggle_focused' });
  },
  write: () => {
    writing.insert(' ');
  },
});

/** Before the field hears of the next key, so that nothing overtakes the space. */
function onNextKey(event: KeyboardEvent): void {
  // Whatever the person does in between ends a double click.
  if (!event.repeat) pressed.value = null;
  space.yieldTo(event.key, event.timeStamp, hasDraggedWithSpace);
}

function onKeydown(event: KeyboardEvent): void {
  if (!event.repeat) releaseKey.cancel();
  const isHandled = event.defaultPrevented;
  const isSaving = matchesChord(savingKey, event, isMac);
  // The browser would save or print the page, which nobody can work with, also in a dialog.
  if (isSaving || matchesChord(printingKey, event, isMac)) event.preventDefault();
  // The message about the end lies over the board, so no key may reach what is below.
  if (host.value === null || isHandled || ended.value !== null) return;
  if (mute.swallows(event.timeStamp)) {
    event.preventDefault();
    return;
  }
  const focus = focusKind(event.target, host.value);
  if (event.key === ' ' && focus === 'canvas') {
    event.preventDefault();
    space.press(event.timeStamp, writing.isReady());
    return;
  }
  if (focus === 'canvas' && ballot.press(event)) {
    event.preventDefault();
    return;
  }
  const state = engineState.value;
  const situation: KeySituation = {
    isMac,
    focus,
    canFollowFromField:
      page.value !== null &&
      isEmptyField(event.target, page.value) &&
      connecting.canFollow.value &&
      selected.value.every(({ kind }) => kind === 'note' || kind === 'shape'),
    typesIntoSelection:
      movable.value.length === 1 &&
      state?.selection.length === 1 &&
      state.selectedBy === 'pointer' &&
      mayEdit.value &&
      !voting.isOpen.value,
    singleKeys: currentMe.value?.preferences.singleKeyShortcuts ?? true,
    ownKeys: ownKeys.value,
  };
  if (holdsRoom(event, situation)) roomKey.press(event.code);
  const found = actionFor(event, situation);
  if (found === null) {
    // The key has got another command, but people still press it out of habit.
    if (isSaving && focus !== 'dialog') showNotice({ text: text('board.savesItself') });
    return;
  }
  const { action, actsOnRelease } = found;
  if (actsOnRelease) {
    event.preventDefault();
    releaseKey.press(event.code, event.timeStamp, () => {
      act(action);
    });
    return;
  }
  // After the last area the key belongs to the browser.
  if (action.type === 'next_area' && !leaveForNextArea()) return;
  if (action.type === 'focus_next' || action.type === 'focus_previous') {
    // With nothing in focus Tab begins at the top of the page, as everywhere.
    if (event.target === document.body) return;
    // After the last object the key belongs to the browser.
    if (desk?.engine.run({ type: action.type }) === true) event.preventDefault();
    return;
  }
  event.preventDefault();
  // A key held a little too long adds only one object.
  if (action.type === 'follow' && event.repeat) return;
  if (action.type === 'export') openExport('save', 'last');
  else if (action.type === 'print') openExport('print', 'last');
  else act(action);
}

/** While the bar measures itself nobody sees it, and nothing in it takes the focus. */
const awaitsBar = computed(
  () =>
    barBounds.value !== null &&
    !showsVotesOnly.value &&
    (selectionBar.value === null || selectionBar.value.rect.width === 0),
);

function isOnCanvas(): boolean {
  return host.value !== null && focusKind(document.activeElement, host.value) === 'canvas';
}

/** Says whether there is one. */
function leaveForNextArea(): boolean {
  if (!isOnCanvas()) return goToNextArea();
  // The bar for what has just been selected appears with the next picture.
  requestAnimationFrame(() => requestAnimationFrame(goOnFromCanvas));
  return true;
}

function goOnFromCanvas(): void {
  // Meanwhile the person may have gone elsewhere.
  if (!isOnCanvas()) return;
  if (awaitsBar.value) watch(awaitsBar, goOnFromCanvas, { once: true, flush: 'post' });
  else goToNextArea();
}

function goToNextArea(): boolean {
  const area = nextArea(shownAreas(document), document.activeElement);
  if (area === null) return false;
  if (area === host.value) desk?.engine.focus();
  else focusArea(area);
  return true;
}

/** A press on the object takes the focus from the field that waits for the next character. */
function onCanvasClick(): void {
  // A key held for this click does not choose a tool as well.
  releaseKey.cancel();
  if (host.value === null || !writing.isReady()) return;
  if (focusKind(document.activeElement, host.value) === 'canvas') writing.resume();
}

/** What a double click does to texts, it does to pictures with their part shown. */
function cropSelected(): void {
  const [only, other] = movable.value;
  if (mayEdit.value && other === undefined && only?.kind === 'image') cropped.value = only;
}

function onKeyup(event: KeyboardEvent): void {
  releaseKey.release(event.code, event.timeStamp);
  roomKey.release(event.code);
  if (event.key === ' ') space.release(event.timeStamp, event.shiftKey, hasDraggedWithSpace);
}

function onBlur(): void {
  releaseKey.cancel();
  roomKey.cancel();
  space.cancel();
}

function onPointerdown(): void {
  mute.end();
  // Whoever drags holds the key, however short that is.
  releaseKey.cancel();
}

function reconnect(): void {
  // After signing in again, the new session has an end of its own.
  if (ended.value === 'signed_out') void refreshSessionEnd();
  desk?.session?.reconnect();
}

/** The person may have signed in again in the other window. */
function onVisibilityChange(): void {
  // Whoever closes or reloads the page also hides it, and keeps the last characters.
  if (document.visibilityState === 'hidden') writing.save();
  else if (ended.value === 'signed_out') reconnect();
}

const askAgainForParts = useAskAgain();

async function start(element: HTMLElement): Promise<void> {
  // The canvas measures text, which only is right once the typeface is there.
  const [{ createEngine }] = await Promise.all([
    import('@zukumi/engine'),
    document.fonts.load('16px Figtree'),
    document.fonts.load('italic 16px Figtree'),
  ]);
  desk = new Desk({
    createEngine: ({ onIntent, onState }): Engine =>
      createEngine({
        host: element,
        load: (load) => untilLoaded(load, askAgainForParts)(),
        loadMedia: pictures.load,
        theme: colorMode.value === 'dark' ? 'dark' : 'light',
        reducedMotion: isMotionReduced.value,
        laser: laserColor.value,
        wheel: wheel.value,
        notePaper: notePaper.value,
        authors: shownAuthors.value,
        figures: figures.value,
        mayProtect: mayProtect.value,
        ...snapping.value,
        addKey: isMac ? 'meta' : 'control',
        eraser: eraser.value,
        asksAssignee: assigningState.value === 'on',
        isFixed: wouldBeRefused,
        closedPads: closed.value,
        apart,
        slide,
        readOnly: !mayEdit.value,
        boardLanguage: board.language,
        hyphenate: null,
        templates: templatesFrom(requiredDefaults()),
        labels: labels.value,
        newId: () => crypto.randomUUID(),
        onIntent,
        onState,
      }),
    openSession: (events) =>
      openBoard(
        {
          board: board.id,
          person: currentMe.value?.person.id ?? '',
          right: board.right,
          clock,
          askAgain,
        },
        events,
      ),
    nameOf: personName,
    linked: linkedObject(route.hash),
    lastView: openingOf(board),
    canvasSize: () => ({ width: element.clientWidth, height: element.clientHeight }),
    // The next visit starts elsewhere if this fails, nothing else is lost.
    saveView: (view) => {
      const size = { width: element.clientWidth, height: element.clientHeight };
      // A canvas that is not laid out has no size worth keeping.
      const visited = size.width > 0 && size.height > 0 ? { ...view, size } : view;
      void saveVisit(board.id, visited).catch(() => undefined);
    },
    listener: {
      engineChanged: (state) => {
        if (state.gesture !== 'none') {
          hasDraggedWithSpace = true;
          // The key was held for this, and does not choose a tool as well.
          releaseKey.cancel();
        }
        engineState.value = state;
      },
      sessionChanged: (state) => {
        sessionState.value = state;
        revision.value += 1;
        emit('session', state);
      },
      stepped: () => {
        undoOffer.withdraw();
      },
      committed: confirmChange,
      kept: (objects) => {
        showNotice({ text: text('done.kept', { count: objects.length }) });
      },
      changed: (ids) => {
        writing.changed(ids);
        authors.notice(ids);
        pictures.changed(ids);
      },
      revertText: writing.revertText,
      write: writing.write,
      stopWriting: writing.end,
      check: writing.check,
      chooseAssignee: ({ object, at }) => {
        writing.end();
        assigning.value = { at, objects: [object] };
      },
      takeAssignee: takeOff,
      pick: (object) => placing.value?.giveToHeld(object),
      linkBroken: () => {
        showNotice({ text: text('link.gone') });
      },
      menu: openMenu,
      mayDelete,
      offerTarget: connecting.show,
      nothingBeyond: (axis) => {
        showNotice({ text: text(`room.nothing.${axis}`) });
      },
      duplicate: (ids, by) => {
        const view = desk?.session?.view;
        objectActions.duplicate(
          ids.flatMap((id) => view?.get(id) ?? []),
          by,
        );
      },
      boardChanged: () => {
        emit('changed');
      },
      workshopMessage: (message) => {
        // A new connection may have missed some, and a new name of the board.
        if (message.type === 'connected' || message.type === 'reactions_changed') {
          void reactions.refresh();
        }
        if (message.type === 'connected' || message.type === 'withheld_changed') {
          hidingTurn.value += 1;
        }
        if (message.type === 'connected') emit('changed');
        emit('workshop', message);
      },
      talkMessage: (message) => {
        emit('talk', message);
      },
      comment: (anchor) => {
        emit('comment', anchor);
      },
      pin: (pin) => {
        emit('pin', pin);
      },
      rejected: explainRejection,
      pictureMissing: async (picture) => {
        if (!(await pictures.sendAgain(picture))) showNotice({ text: text('picture.gone') });
      },
      hidden: (count) => {
        showNotice({ text: text('rounds.overtaken', { count }) });
      },
      addedOpenly: openObjects.added,
      unnamed: (notes) => {
        const written = writing.object.value;
        if (written !== null && notes.has(written)) writing.end();
        const selection = engineState.value?.selection ?? [];
        desk?.engine.select(selection.filter((id) => !notes.has(id)));
      },
      revealed: showRevealed,
      placed: (notes) => {
        const last = [...notes].at(-1);
        if (last !== undefined) desk?.engine.camera.ensureVisible(last);
      },
      storageFailed: () => {
        showNotice({ text: text('saving.storage') });
      },
      othersChanged: (count) => {
        revision.value += 1;
        bundle.add(count);
      },
    },
  });
  desk.setQuiet(incognito !== null);
  await desk.open();
  authors.notice(desk.session?.view.ids() ?? []);
  forgetLink();
  void pictures.begin(desk);
  desk.engine.setPins(pins);
  desk.setObstacles(obstacles.value);
  desk.engine.setBadges(badges.value);
  desk.choosePointers(pointers.value);
  const prepared = writing.prepare(desk);
  try {
    await applyLanguage();
  } catch {
    // Without the patterns the board stays of use. A missing text field is told about first.
    void prepared.then(untilLoaded(applyLanguage, askAgain));
  }
  await prepared;
  loadAhead();
  void prepareFigures();
}

/** The language and its patterns change together, or people would see different lines. */
async function applyLanguage(): Promise<void> {
  const boardLanguage = board.language;
  const { loadHyphenate } = await import('@zukumi/engine');
  const hyphenate = await loadHyphenate(boardLanguage);
  // Another language may have been chosen while the patterns were loading.
  if (boardLanguage === board.language) desk?.engine.update({ boardLanguage, hyphenate });
}

function requiredDefaults(): ToolDefaults {
  if (defaults.value === null) throw new Error('A board needs a signed-in person');
  return defaults.value;
}

/** Null takes the laser pointer away, also from whoever draws with it right now. */
const laserColor = computed(() =>
  incognito === null ? (currentMe.value?.person.color ?? null) : null,
);
const laser = computed(() =>
  laserColor.value === null
    ? null
    : { isOn: engineState.value?.tool === 'laser', toggle: toggleLaser },
);
const pointers = computed<PointerChoice>(() => ({
  showOwn: currentMe.value?.preferences.showOwnPointer ?? true,
  others: otherPointers.areShown.value ? (incognito?.center ?? 'moving') : 'hidden',
}));

watch(pointers, (choice) => desk?.choosePointers(choice));
watch(laserColor, (laser) => desk?.engine.update({ laser }), { flush: 'sync' });
watch(
  () => incognito !== null,
  (isQuiet) => desk?.setQuiet(isQuiet),
  { flush: 'sync' },
);
watch(obstacles, (rects) => desk?.setObstacles(rects));

/** Height at the lower edge that is taken while somebody writes on a touch screen. */
const heightBelow = shallowRef(0);
watch(
  [writingArea, obstacles],
  ([area]) => {
    heightBelow.value = area?.offsetHeight ?? 0;
  },
  { flush: 'post' },
);

/** Brings what somebody writes in back into sight once there is less room for it. */
function showWritten(): void {
  // The canvas learns about its own size in between.
  requestAnimationFrame(() => {
    const id = writing.object.value;
    const isBesideCanvas = panel.value?.contains(document.activeElement) === true;
    if (id === null || isBesideCanvas) return;
    measure();
    desk?.setObstacles(obstacles.value);
    desk?.engine.camera.ensureVisible(id);
  });
}

/** The browser scrolls to the caret, but only the field. The view goes there instead, with everything on it. */
function followCaret(): void {
  const field = page.value;
  if (field === null || desk === null) return;
  const { scrollLeft: x, scrollTop: y } = field;
  if (x === 0 && y === 0) return;
  field.scrollTo(0, 0);
  const { camera } = desk.engine;
  const { center, zoom } = camera.view;
  camera.jumpTo({ zoom, center: { x: center.x + x / zoom, y: center.y + y / zoom } });
}
watch([() => canvasSize.value.width, () => canvasSize.value.height, covered], showWritten);
watch(
  writingArea,
  (area) => {
    if (area !== null && area.offsetHeight > 0) showWritten();
  },
  { flush: 'post' },
);

/** Where the slide lies on the board, `null` without one or once it is gone. */
const slideArea = computed(() => {
  void revision.value;
  return slide === null ? null : (desk?.engine.bounds(slide) ?? null);
});
useSlideView({
  slide: () => slide,
  room: () => {
    void obstacles.value;
    // The toolbar comes and goes with the tools, and the slide shall not move for that.
    return [strip.value?.offsetHeight, panel.value?.offsetWidth, panel.value?.offsetHeight];
  },
  size: () => `${String(canvasSize.value.width)} ${String(canvasSize.value.height)}`,
  current: () => desk?.engine.camera.view ?? null,
  view: computed(() => engineState.value?.view ?? null),
  isThere: () => slideArea.value !== null,
  isWriting: () => writing.object.value !== null,
  isBusy,
  fill: (id) => {
    desk?.engine.camera.fill(id);
    return desk?.engine.camera.view ?? null;
  },
  strayed: () => {
    emit('strayed');
  },
  afterLayout: (run) => requestAnimationFrame(run),
});
watch(
  () => slide,
  (shown) => desk?.engine.update({ slide: shown }),
);
watch(
  () => pins,
  (shown) => desk?.engine.setPins(shown),
);
watch(mayEdit, (isAllowed) => desk?.engine.update({ readOnly: !isAllowed }));
watch(eraser, (takes) => desk?.engine.update({ eraser: takes }));
watch(assigningState, (state) => desk?.engine.update({ asksAssignee: state === 'on' }));
watch(wheel, (does) => desk?.engine.update({ wheel: does }));
watch(mayProtect, (isAllowed) => desk?.engine.update({ mayProtect: isAllowed }));
watch(shownAuthors, (shown) => desk?.engine.update({ authors: shown }));
watch(notePaper, (paper) => desk?.engine.update({ notePaper: paper }));
watch(snapping, (changed) => desk?.engine.update(changed));
watch(isMotionReduced, (reducedMotion) => desk?.engine.update({ reducedMotion }));
// At once, because a choice can place an object in the same moment.
watch(
  defaults,
  (changed) => {
    if (changed !== null) desk?.engine.update({ templates: templatesFrom(changed) });
  },
  { flush: 'sync' },
);
watch(
  () => engineState.value?.tool,
  (tool) => {
    if (tool !== 'shape') isShapePickerOpen.value = false;
  },
);
watch(
  () => colorMode.value,
  (scheme) => desk?.engine.update({ theme: scheme === 'dark' ? 'dark' : 'light' }),
);
watch(
  () => board.language,
  () => {
    applyLanguage().catch((error: unknown) => {
      showNotice({ text: problemText(error) });
    });
  },
);
const { locale } = useI18n();
watch([locale, ballot.badges, authors.names, () => incognito], () =>
  desk?.engine.update({ labels: labels.value }),
);
watch(
  () => authorDisplay.value,
  () => {
    authors.notice(desk?.session?.view.ids() ?? []);
  },
);
/** In a phase for writing the note is chosen and stays it. Nobody is interrupted for that. */
watch(
  () => (leadsRound ? undefined : phaseTools?.join()),
  (_now, before) => {
    if (before?.split(',').includes('note') && !phaseTools?.includes('note')) letGoOfNote();
    const state = engineState.value;
    if (leadsRound || phaseTools === null || state === null || !mayEdit.value) return;
    if (writing.object.value !== null || state.gesture !== 'none') return;
    if (phaseTools.includes('note')) chooseTool('note', true);
    else if (!(phaseTools as readonly string[]).includes(state.tool)) chooseTool('select');
  },
);
watch(
  () => sessionState.value?.status,
  (status) => {
    if (status === 'offline') {
      announce(offlineText(text, sessionState.value?.waitingObjects ?? 0));
    }
  },
);
const troubles = computed(() => {
  const state = sessionState.value;
  return (
    (state?.keptTexts.length ?? 0) +
    (state?.overruled.length ?? 0) +
    (state?.undecided.length ?? 0) +
    (state?.lateNotes.length ?? 0)
  );
});
let holdingBackNotice = 0;
watch(isHoldingBack, (isLong) => {
  if (isLong) holdingBackNotice = showNotice({ text: text('saving.holdingBack') });
  else dismissNotice(holdingBackNotice);
});
watch(troubles, (count, before) => {
  if (count > before) announce(text('saving.attention'));
  if (count === 0) isUnsavedOpen.value = false;
});

defineExpose({
  reveal,
  placing: () => placing.value,
  assignable: () => assignable.value,
  counts: () => counts.value,
  hold,
  loadPeople: loadNamedPeople,
  placeFor: (anchor: ThreadAnchor): ThreadAnchor => {
    const isGone =
      anchor.type === 'object' && (desk?.engine.bounds(anchor.object) ?? null) === null;
    return isGone
      ? { type: 'point', at: engineState.value?.view.center ?? { x: 0, y: 0 } }
      : anchor;
  },
  bringBack,
  insertFromFile,
  allObjects,
  changeStart,
  view: () => engineState.value?.view ?? null,
  show: (view: BoardDetails['view']) => {
    if (view !== null) desk?.engine.camera.jumpTo(view);
  },
  summon: (view: BoardDetails['view']) => {
    if (view !== null) desk?.session?.summon(view);
  },
  frames: () => {
    void revision.value;
    return framesInOrder(allObjects()).map((frame) => ({
      id: frame.id,
      name: shortText(frame) || text('kind.frame'),
    }));
  },
  nameOf: (id: Id) => {
    const object = desk?.session?.view.get(id);
    return object === undefined ? null : shortText(object) || text('board.describe.empty');
  },
  objectOf: (id: Id) => {
    void revision.value;
    return desk?.session?.view.get(id) ?? hiddenParts.value?.objectOf(id);
  },
  askToHide: (id: Id) => hiddenParts.value?.ask(id),
  showObject: (object: Id) => {
    showObjects([object]);
  },
  removeObject: (id: Id) => {
    const object = desk?.session?.view.get(id);
    if (object === undefined) return;
    desk?.engine.select([id]);
    remove([object]);
  },
  areaOf: (object: Id) => desk?.engine.bounds(object) ?? null,
  showArea: (area: Rect) => {
    desk?.engine.camera.jumpTo(viewOfRect(area, canvasSize.value));
  },
  isBusy,
  isActing,
  toggleSearch,
  sortRound,
  /** Where a round can take place, `null` until there is a first picture. */
  startPlaces: () => {
    const state = engineState.value;
    const view = desk?.session?.view;
    if (state === null || view === undefined) return null;
    return startPlaces(view, state.view, canvasSize.value);
  },
} satisfies BoardHandle & Record<string, unknown>);

onMounted(() => {
  if (host.value === null) return;
  start(host.value).catch((error: unknown) => {
    emit('failed', error);
  });
  globalThis.addEventListener('keydown', onNextKey, { capture: true });
  globalThis.addEventListener('keydown', onKeydown);
  globalThis.addEventListener('keyup', onKeyup);
  globalThis.addEventListener('blur', onBlur);
  globalThis.addEventListener('pointerdown', onPointerdown);
  globalThis.addEventListener('online', reconnect);
  document.addEventListener('visibilitychange', onVisibilityChange);
});
onBeforeUnmount(() => {
  globalThis.removeEventListener('keydown', onNextKey, { capture: true });
  globalThis.removeEventListener('keydown', onKeydown);
  globalThis.removeEventListener('keyup', onKeyup);
  globalThis.removeEventListener('blur', onBlur);
  globalThis.removeEventListener('pointerdown', onPointerdown);
  globalThis.removeEventListener('online', reconnect);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  bundle.stop();
  dismissNotices();
  writing.close();
  pictures.close();
  desk?.close();
});

function insertText(id: Id): void {
  void desk?.session?.insertText(id, freeNotePlace());
}

function freeNotePlace(): Point {
  return desk?.engine.freePlace({ width: 200, height: 200 }) ?? { x: 0, y: 0 };
}

function showObjects(objects: Id[]): void {
  desk?.engine.select(objects);
  desk?.engine.camera.show(objects);
}

/** Come back from the server, which alone still knows them. */
const awaited = shallowRef<readonly Id[]>([]);

function bringBack(objects: readonly Id[]): void {
  awaited.value = objects;
  desk?.perform(
    objects.map((object) => ({ op: 'restore', object })),
    [],
  );
}

watch(revision, () => {
  const view = desk?.session?.view;
  const back = awaited.value.filter((id) => view?.get(id) !== undefined);
  if (back.length === 0) return;
  awaited.value = [];
  desk?.engine.select(back);
  // They return to their places. Whoever sees those already keeps the view.
  desk?.engine.camera.include(back);
});

/** Puts objects from a file on free space, as new ones that nobody here has written. */
async function insertFromFile(objects: readonly BoardObject[]): Promise<void> {
  const [{ cloneOperations }, { areaOf, offsetTo }, { highestOrder }] = await Promise.all([
    import('@zukumi/model/text'),
    import('~/board-file/bring-in'),
    import('~/connection/adoption'),
    loadEngineParts(),
  ]);
  const view = desk?.session?.view;
  const area = areaOf(objects);
  if (desk === null || view === undefined || area === null || !mayEdit.value) return;
  const { operations, texts } = cloneOperations(objects, {
    newId: () => crypto.randomUUID(),
    by: offsetTo(area, desk.engine.freePlace(area)),
    order: { below: highestOrder(view), above: null },
    origin: 'import',
  });
  const created = operations.flatMap((operation) =>
    operation.op === 'create' ? [operation.object] : [],
  );
  desk.perform(operations, created, texts);
  desk.engine.camera.show(created);
}

function allObjects(): BoardObject[] {
  const view = desk?.session?.view;
  return view === undefined ? [] : [...view.ids()].flatMap((id) => view.get(id) ?? []);
}

/** The note is only forgotten here once it is on the board or its text is kept. */
async function addLateNote(note: StoredHiddenNote): Promise<void> {
  const outcome = desk?.session?.isAdded(note) === true ? 'added' : await addLate(note);
  if (outcome === 'added') desk?.session?.forgetLate(note.draft.id);
  if (outcome === 'too_late') desk?.session?.keepLate(note);
}

function adoptChange(transaction: Id): void {
  void desk?.session?.adopt(transaction, freeNotePlace());
}
</script>

<template>
  <div class="relative min-h-0 flex-1 overflow-hidden bg-canvas">
    <div
      ref="host"
      class="board-canvas absolute inset-0"
      data-area="canvas"
      :lang="board.language"
      @pointerdown.capture="rememberClick"
      @pointerup.capture="rememberClick"
      @click="onCanvasClick"
      @dblclick="cropSelected"
      @wheel.passive="ownInput.scrolled()"
    />
    <RoundArea
      v-if="roundRect && engineState"
      :rect="roundRect"
      :view="engineState.view"
      :canvas="canvasSize"
    />
    <HiddenParts
      v-if="boardView && engineState"
      ref="hiddenParts"
      :board="board.id"
      :own="currentMe?.person.id ?? null"
      :may-name="incognito === null"
      :shared="boardView"
      :view="engineState.view"
      :canvas="canvasSize"
      :turn="hidingTurn"
      :may-hide="mayHide"
      :may-see-all="can(right, 'manage_access')"
      :is-presenting="slideArea !== null"
      @preview="desk?.preview('hidden', $event)"
      @own="ownHidden = $event"
      @unfocused="returnFocus"
    />
    <SlideShade
      v-if="slideArea && engineState"
      :rect="slideArea"
      :view="engineState.view"
      :canvas="canvasSize"
    />
    <SlideSurface v-if="slideArea && isFull && laser?.isOn !== true" @turn="emit('turn', $event)" />
    <div
      ref="page"
      class="writing-page pointer-events-none absolute inset-0 overflow-hidden"
      :style="{ bottom: `${heightBelow}px` }"
      @scroll="followCaret"
      @keydown="ownInput.typed()"
      @input="ownInput.typed()"
    />

    <p
      v-if="engineState?.graphics === 'restoring'"
      role="alert"
      class="floating absolute top-1/2 left-1/2 max-w-md -translate-1/2 p-4"
    >
      {{ text('board.graphicsRestoring') }}
    </p>

    <SelectionBar
      v-if="barBounds && !showsVotesOnly"
      ref="selectionBar"
      :objects="selected"
      :bounds="barBounds"
      :parts="partsOfSelection"
      :reach="barReach"
      :line="selectedLine"
      :canvas="canvasSize"
      :obstacles="obstacles"
      :clicked="clicked"
      :pressed="pressed"
      :can-connect="connecting.canConnect.value"
      :is-read-only="!mayEdit"
      :may-protect="mayProtect"
      :is-anchored="movable.some((object) => isAnchored(object))"
      :offered="objectActions.offered.value"
      @change="change"
      @remember="keepChoice"
      @connect="connecting.point"
      @resume="writing.resume"
      @act="act"
      @assign="askWhoTakesCare"
      @more="menu = $event"
    >
      <template #notes="{ notes, side }">
        <LabelChoice
          v-if="mayEdit && desk?.session && notes.length > 0"
          :notes="notes"
          :view="desk.session.view"
          :side="side"
          @change="change"
        />
        <ReactionChoice
          v-if="canReact && selected[0] && selected.length === 1"
          :board="board.id"
          :note="selected[0].id"
          :reactions="reactions.byNote.value.get(selected[0].id)"
          :side="side"
          @toggle="reactions.toggle(selected[0].id, $event)"
        />
      </template>
      <template #place="{ object, side }">
        <LaneChoice
          v-if="boardView"
          :object="object"
          :view="boardView"
          :may-protect="mayProtect"
          :side="side"
          @change="change"
        />
      </template>
      <template #default="{ object, side }">
        <KindControls
          v-if="boardView"
          :object="object"
          :view="boardView"
          :own="ownId"
          :closed-pads="closed"
          :may-protect="mayProtect"
          :side="side"
          :facts="{ votes, authorDisplay }"
          @change="change"
          @lay-out="layOutStack(object.id)"
          @take="desk?.engine.run({ type: 'take_note' })"
          @share="sharePad(object)"
          @add="addAndWrite"
          @replace="object.kind === 'image' && pictures.replace(object)"
          @crop="cropped = object.kind === 'image' ? object : null"
        />
      </template>
    </SelectionBar>

    <TopicButtons
      v-if="selectedAlone?.kind === 'mindmap_node' && boardView && barBounds && desk"
      :key="selectedAlone.id"
      :topic="selectedAlone"
      :view="boardView"
      :engine="desk.engine"
      :bounds="barBounds"
      :canvas="canvasSize"
      :obstacles="obstaclesWithBar"
      @add="addAndWrite"
    />
    <LineButtons
      v-if="selectedLined && boardView && barBounds && desk && host"
      :key="selectedLined.id"
      :object="selectedLined"
      :view="boardView"
      :may-protect="mayProtect"
      :host="host"
      :engine="desk.engine"
      :bounds="barBounds"
      :canvas="canvasSize"
      :obstacles="obstaclesWithBar"
      @add="addAndWrite"
    />

    <GridGrip
      v-if="gripBounds"
      :bounds="gripBounds"
      :canvas="canvasSize"
      :obstacles="obstacles"
      :columns="gridGrip.columns.value"
      @arrange="gridGrip.arrange"
      @drag="gridGrip.drag"
      @step="gridGrip.step"
      @cancel="gridGrip.cancel"
    />

    <VoteButtons
      v-if="ballot.bounds.value && voting.own.value"
      :bounds="ballot.bounds.value"
      :canvas="canvasSize"
      :obstacles="obstacles"
      :own-bar="selectionBar?.rect ?? null"
      :given="ballot.given.value"
      :left="voting.own.value.left"
      :has-more="showsVotesOnly"
      @give="ballot.give"
      @more="objectWithBar = selected[0]?.id ?? null"
    />

    <!-- Without a width it would stand there for a moment as on a phone. -->
    <BoardLayout
      v-if="canvasSize.width > 0"
      :size="canvasSize"
      :side="arrangement.toolbarSide"
      :handedness="arrangement.handedness"
      :has-toolbar="written === null"
      @dock="savePreference({ toolbarSide: $event })"
      @scrolled="measure"
    >
      <template #strip>
        <div
          ref="strip"
          class="mx-auto flex w-fit max-w-full flex-col items-center gap-2 *:pointer-events-auto empty:hidden"
        >
          <slot name="strip" :laser="laser" />
        </div>
      </template>
      <template #hints>
        <p
          v-if="engineState?.graphics === 'unavailable'"
          role="alert"
          class="floating pointer-events-auto mb-3 max-w-md px-4 py-2 text-small"
        >
          {{ text('board.graphicsMissing') }}
        </p>
        <p
          v-if="isWaiting && !ended && !isFull"
          class="floating mb-3 max-w-96 px-4 py-2 text-small"
        >
          {{ text('board.visitWaits') }}
        </p>
        <p
          v-if="!hasRight && !ended && !isFull"
          class="floating mb-3 max-w-96 px-4 py-2 text-small"
        >
          {{
            text(mayComment ? 'board.commentOnly' : 'board.viewOnly', {
              name: placeText.contact(board.place),
            })
          }}
        </p>
        <div ref="several" class="mb-3 empty:hidden">
          <HeldHint v-if="heldPerson" :name="heldPerson.name" @done="letGo" />
          <SeveralHint v-else-if="isSelectingSeveral" @done="endSeveral" />
        </div>
        <PictureStatus
          class="mb-3"
          :uploads="pictures.uploads.value"
          :preparing="pictures.preparing.value"
          @retry="pictures.retry"
          @discard="pictures.discard"
        />
        <RoomBar
          v-if="room.chosen.value"
          class="pointer-events-auto mb-3"
          :room="room.chosen.value"
          @turn="room.turn"
          @widen="room.widen"
          @confirm="room.confirm"
          @cancel="room.cancel"
        />
        <GridBar
          v-if="grid.columns.value !== null"
          class="pointer-events-auto mb-3"
          :columns="grid.columns.value"
          :most="grid.most.value"
          @choose="grid.choose"
          @confirm="grid.confirm"
          @cancel="grid.cancel"
        />
        <button
          v-if="engineState?.contentDirection != null"
          type="button"
          class="floating pointer-events-auto mb-3 flex min-h-11 items-center gap-3 px-4 text-label"
          @click="act({ type: 'show_all' })"
        >
          <AppIcon name="arrow" :style="{ rotate: `${engineState.contentDirection}rad` }" />
          {{ text('board.backToContent') }}
        </button>
      </template>
      <template #invitation>
        <div v-if="hasOffers" class="pointer-events-auto flex flex-wrap justify-center gap-2">
          <UButton color="neutral" variant="outline" @click="inserting.insert('template')">
            <AppIcon name="template" />
            {{ text('insert.template') }}
          </UButton>
          <UButton color="neutral" variant="outline" @click="inserting.insert('list')">
            <AppIcon name="list" />
            {{ text('insert.list') }}
          </UButton>
        </div>
      </template>
      <template #toolbar="{ side, canMove, grab }">
        <div
          ref="toolbar"
          class="max-w-full"
          :class="[
            isToolbarShown ? '*:*:pointer-events-auto' : 'opacity-0',
            { invisible: isAreaOpen },
          ]"
          :data-away="isToolbarShown ? undefined : ''"
          @click="barFocus.onClick"
          @focusin="holdBar"
          @focusout="holdToolbar(false)"
        >
          <BoardToolbar
            v-if="(mayEdit || mayComment) && engineState && defaults"
            v-model:picker="isShapePickerOpen"
            :state="engineState"
            :level="level"
            :side="side"
            :size="arrangement.toolbarSize"
            :labels="arrangement.toolbarLabels"
            :chosen-tools="arrangement.tools"
            :phase-tools="leadsRound || showsAllTools ? null : phaseTools"
            :toolsets="toolsets"
            :can-move="canMove"
            :defaults="defaults"
            :use-template="insertTemplate"
            :recent-shapes="currentMe?.preferences.recentShapes ?? []"
            :context="commandContext"
            :is-outline-open="isOutlineOpen"
            :menu="inserting.menu.value"
            :eraser="eraser"
            @comment="commentHere"
            @room="act({ type: 'make_room' })"
            @choose="chooseFromToolbar"
            @place="placeAtCenter"
            @drag="dragFromToolbar"
            @choose-shape="chooseShape"
            @place-shape="placeShape"
            @change="saveDefaults"
            @cancel="cancelTool"
            @pen="choosePen"
            @erase="eraser = $event"
            @more="toggleInserting"
            @insert="inserting.insert"
            @link="inserting.insertLink"
            @sticker="inserting.insertSticker"
            @undo="undo"
            @redo="redo"
            @outline="act({ type: 'outline' })"
            @help="isHelpOpen = true"
            @grab="grab"
            @all-tools="showsAllTools = true"
            @tools="savePreference({ tools: [...$event] })"
            @dock="savePreference({ toolbarSide: $event })"
          />
        </div>
      </template>
      <template #zoom="{ isColumn, side }">
        <div
          ref="zoomBar"
          class="flex gap-3"
          :class="[
            isColumn ? 'flex-row' : 'flex-col',
            side === 'left' ? 'items-start' : 'items-end',
          ]"
          @click="barFocus.onClick"
          @focusin="barFocus.onFocusin"
        >
          <MiniMap v-if="isMapOpen && desk" :attach="attachMap" />
          <ZoomBar
            v-if="engineState"
            :zoom="engineState.view.zoom"
            :wheel="wheel"
            :note-paper="notePaper"
            :is-column="isColumn"
            :has-selection="engineState.selection.length > 0"
            :start="startState"
            :has-map="isMapOpen"
            :has-frame-list="isFrameListOpen"
            @map="act({ type: 'map' })"
            @frames="act({ type: 'frames' })"
            @wheel="savePreference({ wheel: $event })"
            @paper="savePreference({ notePaper: $event })"
            @selection="act({ type: 'show_selection' })"
            @step="act({ type: $event === 1 ? 'zoom_in' : 'zoom_out' })"
            @reset="act({ type: 'zoom_reset' })"
            @all="act({ type: 'show_all' })"
            @start="changeStart"
          />
        </div>
      </template>
      <template #panel>
        <div
          ref="panel"
          class="pointer-events-auto flex min-h-0 flex-col *:min-h-0 *:overflow-y-auto empty:hidden"
        >
          <ListPanel
            v-if="inserting.list.value !== null"
            :key="inserting.list.value"
            :initial="inserting.list.value"
            @preview="inserting.previewList"
            @insert="inserting.confirmList"
            @close="inserting.closeList"
          />
          <SortPanel
            v-else-if="arranging.mode.value === 'sort'"
            :notes="arranging.notes.value"
            :votes="votes"
            :author-display="authorDisplay"
            :language="board.language"
            :name-of="(person) => writers.get(person) ?? null"
            @preview="arranging.showColumns"
            @apply="arranging.confirm"
            @close="arranging.close"
          />
          <DealPanel
            v-else-if="arranging.mode.value === 'deal'"
            :notes="arranging.notes.value"
            :people="presentPeople"
            :frames="frames"
            @columns="arranging.showColumns"
            @frames="arranging.showDeal"
            @apply="arranging.confirm"
            @close="arranging.close"
          />
          <BoardSearch
            v-else-if="isSearchOpen && desk"
            ref="boardSearch"
            :board="board.id"
            :desk="desk"
            :revision="revision"
            :last="lastQuery"
            :may-replace="mayReplace"
            :may-protect="mayProtect"
            :describe="describeFound"
            @ask="lastQuery = $event"
            @offer-undo="undoOffer.show($event)"
            @close="isSearchOpen = false"
          />
          <FrameList
            v-else-if="isFrameListOpen && boardView"
            :view="boardView"
            :selected="engineState?.selection ?? []"
            :is-read-only="!mayEdit"
            @show="showFrame"
            @change="change"
            @add="chooseTool('frame')"
            @close="closeFrameList"
          />
          <OutlinePanel
            v-else-if="isOutlineOpen && boardView"
            ref="outlinePanel"
            :view="boardView"
            :order="visibleOrder"
            :author-of="authors.authorOf"
            :is-fixed="(object) => isFixed(object, mayProtect)"
            :selected="engineState?.selection ?? []"
            :context="commandContext"
            :written="writing.object.value"
            :counts="ballot.counts.value"
            :can-get-votes="ballot.canGetVotes"
            :votes-left="voting.own.value?.left ?? null"
            @select="selectInOutline"
            @act="actInOutline"
            @vote="(object, change) => ballot.give(change, object)"
            @write="writing.writeAt"
            @refocus="writing.refocus"
            @stop-writing="writing.end"
            @add="addInOutline"
            @close="isOutlineOpen = false"
          />
          <slot v-else name="panel" />
        </div>
      </template>
    </BoardLayout>
    <slot name="card" :tip-of="tipOf" :area="freeArea" />

    <TextBar
      v-if="written && writing.format.value && engineState?.selectionBounds"
      ref="textBar"
      :object="written.id"
      :format="writing.format.value"
      :bounds="engineState.selectionBounds"
      :canvas="canvasSize"
      :obstacles="obstacles"
      :is-on-paper="isOnPaper(written)"
      @run="writing.run"
      @back="writing.refocus"
    />
    <WritingBar
      v-if="written"
      ref="writingBar"
      :format="writing.format.value"
      :is-on-paper="isOnPaper(written)"
      :note="written.kind === 'note' ? written : null"
      @run="writing.run"
      @back="writing.refocus"
      @next="writing.next"
      @done="writing.leave"
      @color="change([{ op: 'set', object: written.id, props: { color: $event } }])"
    />

    <ObjectMenu
      v-if="menu"
      :at="menu"
      :level="level"
      :context="commandContext"
      :is-several="isSelectingSeveral"
      @act="act"
      @more="noticeMoreUsed"
      @close="closeMenu"
    />
    <ObjectInfoPanel
      v-if="informing && board.recordsChanges && incognito === null"
      :at="informing.at"
      :board="board.id"
      :object="informing.object"
      :is-saving="areChangesOnTheirWay"
      @close="endInforming"
    />
    <AssignPanel
      v-if="assigning && assigned.length > 0"
      :at="assigning.at"
      :objects="assigned"
      :own="ownId"
      :present="presentPeople"
      :known="people.last"
      :recent="placing?.recent.value ?? []"
      :counts="counts ?? new Map()"
      :load-people="loadNamedPeople"
      @assign="placing?.assign($event, assigning.objects)"
      @hold="hold"
      @close="endAssigning"
    />
    <NextObjectMenu
      v-if="connecting.offer.value"
      :at="connecting.offer.value.at"
      @choose="connecting.choose"
      @close="connecting.leave"
    />
    <ConnectDialog
      v-if="connecting.search.value"
      :objects="
        [...selected, ...others].filter((object) => isConnectable(object) && !isHidden(object.id))
      "
      :start="connecting.search.value.start"
      @connect="connecting.link"
      @close="connecting.stop"
    />
    <MeasuresPanel
      v-if="measured"
      :at="measured.at"
      :object="measured.object"
      :outer="measured.outer"
      :height="measured.outer.height"
      :is-anchored="isAnchored(measured.object)"
      @run="desk?.engine.run($event)"
      @change="change"
      @close="endMeasuring"
    />
    <DeleteDialog
      v-if="deleting"
      :count="deleting.count"
      @confirm="endDeleting(true)"
      @close="endDeleting(false)"
    />
    <ClearDialog
      v-if="clearing"
      :board="board.id"
      :chosen="clearing"
      :session="() => desk?.session ?? null"
      :reactions="reactions.byNote.value"
      :height-of="heightOf"
      @done="undoOffer.show($event)"
      @close="clearing = null"
    />
    <CropDialog
      v-if="cropped"
      :image="cropped"
      :load="pictures.load"
      @change="change"
      @close="cropped = null"
    />
    <ClosingDialog
      v-if="isClosing && boardView"
      :board="board"
      :view="boardView"
      :votes="votes"
      :note-paper="notePaper"
      :may-export="commandContext.mayExport"
      :has-history="hasHistory"
      :name-of="describing.shortName"
      :load-people="loadNamedPeople"
      :load-picture="pictures.load"
      :finish="finishWorkshop"
      @close="isClosing = false"
    />
    <Teleport
      v-if="exporting && isDrawingArea && commandContext.mayExport && engineState"
      :to="host"
    >
      <AreaPicker
        :purpose="exporting"
        :view="engineState.view"
        :canvas="canvasSize"
        @show="desk?.engine.camera.ensureVisible($event)"
        @confirm="endDrawing"
        @cancel="endDrawing(null)"
      />
    </Teleport>
    <ExportDialog
      v-else-if="exporting && commandContext.mayExport && boardView"
      :purpose="exporting"
      :board="board"
      :view="boardView"
      :start="exportStart"
      :area="exportArea"
      :selection="engineState?.selection ?? []"
      :votes="votes"
      :note-paper="notePaper"
      :name-of="describing.shortName"
      :load-people="loadNamedPeople"
      :load-picture="pictures.load"
      @draw="isDrawingArea = true"
      @settings="leaveForSettings"
      @close="endExport"
    />
    <MoveDialog
      v-if="isMoving"
      :objects="placeable"
      :others="others"
      :frames="goals"
      :bounds-of="(id) => desk?.engine.bounds(id) ?? null"
      @move="moveBy"
      @into="moveIntoFrame"
      @close="endMoving"
    />
    <ReportDialog
      v-if="reported"
      :board="board.id"
      :reported="{ object: reported }"
      @close="reported = null"
    />
    <CommandPalette
      v-if="isPaletteOpen"
      :context="commandContext"
      @act="actFromPalette"
      @insert="insertFromPalette"
      @close="closePalette"
    />
    <TemplateDialog v-if="templates.isOpen.value" :use="templates.insert" @close="closeTemplates" />
    <ShortcutHelp
      v-if="isHelpOpen"
      :single-keys="currentMe?.preferences.singleKeyShortcuts ?? true"
      :without="assigningState === 'on' ? [] : ['assign_me']"
      @close="isHelpOpen = false"
    />
    <UnsavedPanel
      v-if="isUnsavedOpen && sessionState"
      :state="sessionState"
      @close="isUnsavedOpen = false"
      @insert="insertText($event.id)"
      @forget="desk?.session?.forgetText($event)"
      @show="showObjects"
      @understood="desk?.session?.acknowledgeOverruled()"
      @adopt="adoptChange"
      @discard="desk?.session?.discard($event)"
      @add-late="addLateNote"
      @forget-late="desk?.session?.forgetLate($event)"
    />
    <BoardEnded
      v-if="ended"
      :reason="ended"
      :owner="placeText.contact(board.place)"
      :is-visit="board.isVisit"
      @retry="reconnect"
      @later="postpone"
    />
  </div>
</template>
