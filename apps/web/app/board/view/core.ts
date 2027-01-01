import { useBoardTellers, useBoardElements, useBoardState } from './surroundings';
import { useBoardHabits, useBoardPhase } from './person';
import { useBoardObjects, useBoardLinks } from './objects';
import { useBoardToolbar, useBoardToolbarPlace } from './toolbar-habits';
import { useBoardAuthorship } from './authorship';
import { useBoardWishes, useBoardWriting } from './writing';
import { useBoardContents, useBoardInserting } from './contents';
import { useBoardReadings } from './readings';
import { useBoardNaming } from './people';
import { useBoardMovable } from './movable';
import { useBoardActionParts, useBoardActions } from './actions';
import { useBoardConnecting, useBoardLabels } from './connecting';
import { useBoardBar, useBoardLine } from './selection-bar';
import { useBoardClick, useBoardBarPlace } from './clicking';
import { useBoardConfirming, useBoardActing } from './confirming';
import { useBoardUndoing, useBoardChoices } from './changing';
import { useBoardTools, useBoardPointing, useBoardSeveral, useBoardPlacing } from './tools';
import { useBoardOffers } from './offers';
import { useBoardArranging } from './arranging';
import { useBoardFigures, useBoardAssigning, useBoardHolding } from './figures';
import { useBoardGoals } from './frames';
import { useBoardPads, useBoardCommands } from './pads';
import { useBoardPlaces } from './places';
import { useBoardRemoving, useBoardMenus } from './removing';
import {
  useBoardFocused,
  useBoardAct,
  useBoardSteps,
  useBoardViewActions,
  useBoardEditActions,
  useBoardBoardActions,
} from './acting';
import { useBoardExports, useBoardFrameList } from './exporting';
import { useBoardOutline } from './outline';
import { useBoardSearch, useBoardSearchPanel } from './searching';
import { useBoardComments, useBoardRoom, useBoardPalette } from './commenting';
import { useBoardKeys, useBoardKeyPresses, useBoardSituation, useBoardKeyActions } from './keys';
import { useBoardAreas, useBoardPresses } from './areas';
import { useBoardConnection, useBoardLook, useBoardOpening, useBoardStart } from './opening';
import {
  useBoardChangeEvents,
  useBoardTextEvents,
  useBoardArrivals,
  useBoardOthersEvents,
} from './events';
import {
  useBoardPointers,
  useBoardKeyboardRoom,
  useBoardEngineSettings,
  useBoardLanguage,
} from './follow-settings';
import { useBoardSlide } from './slide';
import { useBoardReturning, useBoardFiles, useBoardAwaiting } from './returning';
import { useBoardPhaseTools, useBoardTroubles } from './notices';
import { useBoardHandle, useBoardLookups } from './handle';
import { useBoardLifecycle } from './lifecycle';
import type { LaterParts } from '~/loading/use-later-parts';
import { BoardBase } from './base';
import { boardParts } from './parts';
import type { BoardInput, BoardModels, TellPage } from './types';

/**
 * The open board. Each part uses the ones before it at once, and those after it only once somebody
 * does something. Their order is the order in which they watch and clean up.
 */
export class BoardCore extends BoardBase {
  readonly parts = boardParts(this.later, () => this.actions.objectActions.there);
  readonly tellers = useBoardTellers();
  readonly elements = useBoardElements();
  readonly state = useBoardState();
  readonly habits = useBoardHabits(this);
  readonly phase = useBoardPhase(this);
  readonly objects = useBoardObjects(this);
  readonly links = useBoardLinks(this);
  readonly toolbar = useBoardToolbar(this);
  readonly toolbarPlace = useBoardToolbarPlace(this);
  readonly authorship = useBoardAuthorship(this);
  readonly wishes = useBoardWishes(this);
  readonly writing = useBoardWriting(this);
  readonly contents = useBoardContents(this);
  readonly readings = useBoardReadings(this);
  readonly inserting = useBoardInserting(this);
  readonly naming = useBoardNaming(this);
  readonly movable = useBoardMovable(this);
  readonly actionParts = useBoardActionParts(this);
  readonly actions = useBoardActions(this);
  readonly connecting = useBoardConnecting(this);
  readonly labels = useBoardLabels(this);
  readonly bar = useBoardBar(this);
  readonly line = useBoardLine(this);
  readonly click = useBoardClick(this);
  readonly barPlace = useBoardBarPlace(this);
  readonly confirming = useBoardConfirming(this);
  readonly acting = useBoardActing(this);
  readonly undoing = useBoardUndoing(this);
  readonly choices = useBoardChoices(this);
  readonly tools = useBoardTools(this);
  readonly pointing = useBoardPointing(this);
  readonly offers = useBoardOffers(this);
  readonly several = useBoardSeveral(this);
  readonly placing = useBoardPlacing(this);
  readonly arranging = useBoardArranging(this);
  readonly figures = useBoardFigures(this);
  readonly assigning = useBoardAssigning(this);
  readonly holding = useBoardHolding(this);
  readonly goals = useBoardGoals(this);
  readonly pads = useBoardPads(this);
  readonly commands = useBoardCommands(this);
  readonly places = useBoardPlaces(this);
  readonly removing = useBoardRemoving(this);
  readonly menus = useBoardMenus(this);
  readonly focused = useBoardFocused(this);
  readonly act = useBoardAct(this);
  readonly steps = useBoardSteps(this);
  readonly viewActions = useBoardViewActions(this);
  readonly editActions = useBoardEditActions(this);
  readonly boardActions = useBoardBoardActions(this);
  readonly exports = useBoardExports(this);
  readonly frameList = useBoardFrameList(this);
  readonly outline = useBoardOutline(this);
  readonly search = useBoardSearch(this);
  readonly searchPanel = useBoardSearchPanel(this);
  readonly comments = useBoardComments(this);
  readonly room = useBoardRoom(this);
  readonly palette = useBoardPalette(this);
  readonly keys = useBoardKeys(this);
  readonly keyPresses = useBoardKeyPresses(this);
  readonly situation = useBoardSituation(this);
  readonly keyActions = useBoardKeyActions(this);
  readonly areas = useBoardAreas(this);
  readonly presses = useBoardPresses(this);
  readonly connection = useBoardConnection(this);
  readonly look = useBoardLook(this);
  readonly opening = useBoardOpening(this);
  readonly changeEvents = useBoardChangeEvents(this);
  readonly textEvents = useBoardTextEvents(this);
  readonly arrivals = useBoardArrivals(this);
  readonly othersEvents = useBoardOthersEvents(this);
  readonly start = useBoardStart(this);
  readonly pointers = useBoardPointers(this);
  readonly keyboardRoom = useBoardKeyboardRoom(this);
  readonly slide = useBoardSlide(this);
  readonly returning = useBoardReturning(this);
  readonly files = useBoardFiles(this);
  readonly handle = useBoardHandle(this);
  readonly lookups = useBoardLookups(this);

  constructor(props: BoardInput, emit: TellPage, models: BoardModels, later: LaterParts) {
    super(props, emit, models, later);
    useBoardEngineSettings(this);
    useBoardLanguage(this);
    useBoardPhaseTools(this);
    useBoardTroubles(this);
    useBoardLifecycle(this);
    useBoardAwaiting(this);
  }
}

export function openCore(
  props: BoardInput,
  emit: TellPage,
  models: BoardModels,
  later: LaterParts,
): BoardCore {
  return new BoardCore(props, emit, models, later);
}
