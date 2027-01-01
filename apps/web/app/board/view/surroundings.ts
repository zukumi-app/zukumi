import type { EngineState } from '@zukumi/engine';
import type { BoardObject, Id, Point, Rect } from '@zukumi/model';
import type { SessionState } from '~/connection/session-contract';
import { usePersonName, useShortName } from '~/people/use-person-name';
import type { BarAnchor } from '~/selection/bar-place';
import { usePlaceText } from '~/teams/use-place-text';
import type { BarWish } from '~/writing/text-field';
import { useObstacles } from '../use-obstacles';
import { useOtherPointers } from '../use-other-pointers';

export interface BoardTellersPart {
  readonly text: ReturnType<typeof useText>;
  readonly personName: ReturnType<typeof usePersonName>;
  readonly problemText: ReturnType<typeof useProblemText>;
  readonly shortName: ReturnType<typeof useShortName>;
  readonly preferences: ReturnType<typeof usePreferences>;
  readonly otherPointers: ReturnType<typeof useOtherPointers>;
  readonly colorMode: ReturnType<typeof useColorMode>;
  readonly placeText: ReturnType<typeof usePlaceText>;
}

/** Objects the person wants to put somebody in charge of, and where the panel for it opens. */
export interface Assigning {
  readonly at: Point;
  readonly objects: readonly Id[];
  /** The button of the bar that has asked. */
  readonly beside?: BarAnchor;
}

/** What words and habits of the page the board needs. */
export function useBoardTellers(): BoardTellersPart {
  const text = useText();
  const personName = usePersonName();
  const shortName = useShortName();
  const placeText = usePlaceText();
  const problemText = useProblemText();
  const preferences = usePreferences();
  const otherPointers = useOtherPointers();
  const colorMode = useColorMode();

  return {
    text,
    personName,
    problemText,
    shortName,
    preferences,
    otherPointers,
    colorMode,
    placeText,
  };
}

export interface BoardElementsPart {
  readonly host: ShallowRef<HTMLElement | null>;
  readonly measure: () => void;
  readonly writingBar: ShallowRef<{
    readonly bar: HTMLElement | null;
    ask: (wish: BarWish) => void;
  } | null>;
  readonly page: ShallowRef<HTMLElement | null>;
  readonly canvasSize: Readonly<ShallowRef<Rect>>;
  readonly obstacles: Readonly<ShallowRef<readonly Rect[]>>;
  readonly panel: ShallowRef<HTMLElement | null>;
  readonly writingArea: ComputedRef<HTMLElement | null>;
  readonly strip: ShallowRef<HTMLElement | null>;
  readonly toolbar: ShallowRef<HTMLElement | null>;
  /** The part of the toolbar that opens beside the bar. */
  readonly offers: ShallowRef<HTMLElement | null>;
  readonly several: ShallowRef<HTMLElement | null>;
  readonly zoomBar: ShallowRef<HTMLElement | null>;
}

/** The parts of the page that the board measures and asks. */
export function useBoardElements(): BoardElementsPart {
  const host = shallowRef<HTMLElement | null>(null);
  const page = shallowRef<HTMLElement | null>(null);
  const toolbar = shallowRef<HTMLElement | null>(null);
  const offers = shallowRef<HTMLElement | null>(null);
  const zoomBar = shallowRef<HTMLElement | null>(null);
  const strip = shallowRef<HTMLElement | null>(null);
  const several = shallowRef<HTMLElement | null>(null);
  const panel = shallowRef<HTMLElement | null>(null);
  const writingBar = shallowRef<{
    readonly bar: HTMLElement | null;
    ask: (wish: BarWish) => void;
  } | null>(null);

  /** On touch screens it covers the lower edge, together with the keyboard below it. */
  const writingArea = computed(() => writingBar.value?.bar ?? null);
  const {
    rects: obstacles,
    size: canvasSize,
    measure,
  } = useObstacles(host, [toolbar, zoomBar, strip, several, panel, writingArea]);

  return {
    host,
    measure,
    writingBar,
    page,
    canvasSize,
    obstacles,
    panel,
    writingArea,
    strip,
    toolbar,
    offers,
    several,
    zoomBar,
  };
}

export interface BoardStatePart {
  readonly sessionState: ShallowRef<SessionState | null>;
  readonly isStorageLost: ShallowRef<boolean>;
  readonly engineState: ShallowRef<EngineState | null>;
  readonly revision: ShallowRef<number>;
  readonly isShapePickerOpen: ShallowRef<boolean>;
  readonly menu: ShallowRef<Point | null>;
  readonly measuringAt: ShallowRef<Point | null>;
  readonly informing: ShallowRef<{ readonly at: Point; readonly object: Id } | null>;
  readonly assigning: ShallowRef<Assigning | null>;
  readonly ownHidden: ShallowRef<ReadonlySet<Id>>;
  readonly reported: ShallowRef<Id | null>;
  readonly hiddenParts: ShallowRef<{
    ask: (object: Id) => void;
    objectOf: (object: Id) => BoardObject | undefined;
  } | null>;
  readonly isSelectingSeveral: ShallowRef<boolean>;
  readonly isMoving: ShallowRef<boolean>;
  readonly deleting: ShallowRef<{ readonly count: number; readonly objects: Id[] } | null>;
  readonly isMapOpen: ShallowRef<boolean>;
  readonly isPaletteOpen: ShallowRef<boolean>;
  readonly eraser: ShallowRef<'whole' | 'part'>;
  readonly hidingTurn: ShallowRef<number>;
}

/** What is open, chosen and shown right now. */
export function useBoardState(): BoardStatePart {
  const engineState = shallowRef<EngineState | null>(null);
  const isPaletteOpen = shallowRef(false);
  const isMapOpen = shallowRef(false);
  const sessionState = shallowRef<SessionState | null>(null);

  /** The browser could not store something, so what waits may only be on this page. */
  const isStorageLost = shallowRef(false);

  /** Counts changes of the document, because the view itself always is the same object. */
  const revision = shallowRef(0);
  const menu = shallowRef<Point | null>(null);
  const isMoving = shallowRef(false);

  /** What the person is about to report. */
  const reported = shallowRef<Id | null>(null);

  /** What is hidden from others. Everything about it loads later. */
  const hiddenParts = shallowRef<{
    ask: (object: Id) => void;
    objectOf: (object: Id) => BoardObject | undefined;
  } | null>(null);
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
  const assigning = shallowRef<Assigning | null>(null);

  /** Every click adds an object to the selection or takes it out. */
  const isSelectingSeveral = shallowRef(false);

  /** What the eraser takes, for as long as the board is open. */
  const eraser = shallowRef<'whole' | 'part'>('whole');

  /** From choosing the shape tool until a shape is chosen or the tool changes. */
  const isShapePickerOpen = shallowRef(false);

  return {
    sessionState,
    isStorageLost,
    engineState,
    revision,
    isShapePickerOpen,
    menu,
    measuringAt,
    informing,
    assigning,
    ownHidden,
    reported,
    hiddenParts,
    isSelectingSeveral,
    isMoving,
    deleting,
    isMapOpen,
    isPaletteOpen,
    eraser,
    hidingTurn,
  };
}
