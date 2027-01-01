import type { Badge, Engine, EngineState } from '@zukumi/engine';
import type { BoardObject, ObjectOf, Rect } from '@zukumi/model';
import { growsDown, isLined, type Lined } from '~/kinds/lined';
import { rectOnCanvas, type CanvasSize } from '~/rounds/visible-rect';
import type { LineRoom } from '~/selection/bar-place';
import { withPlatesBelow } from '~/selection/bar-placing';
import { withButtonsBelow } from '~/votes/place';
import type { Now } from './types';

export interface BoardBarRoomPart {
  readonly partsOfSelection: () => readonly Rect[];
  readonly barReach: ComputedRef<number>;
  readonly selectedAlone: ComputedRef<BoardObject | undefined>;
  readonly selectedLined: ComputedRef<Lined | null>;
  readonly selectedLine: ComputedRef<LineRoom | null>;
}

interface BarSurroundings {
  readonly desk: {
    readonly engine: Pick<Engine, 'bounds' | 'badgeReach' | 'lineAreas'>;
  } | null;
  readonly state: { readonly engineState: Now<Pick<EngineState, 'selection' | 'view'> | null> };
  readonly elements: { readonly canvasSize: Now<CanvasSize> };
  readonly objects: { readonly selected: Now<readonly BoardObject[]> };
  readonly movable: { readonly movable: Now<readonly BoardObject[]> };
  readonly phase: { readonly mayEdit: Now<boolean> };
  readonly pads: { readonly badges: Now<readonly Pick<Badge, 'object'>[]> };
  readonly connecting: { readonly ballot: { readonly bounds: Now<Rect | null> } };
}

/** The room around the selection. */
export function useBoardBarRoom(core: BarSurroundings): BoardBarRoomPart {
  /** Among more there is no gap for a bar, and looking for one would take too long. */
  const mostParts = 50;

  /** The selected objects on the canvas. Lines are left out, as most of the area around them is empty. */
  function partsOfSelection(): readonly Rect[] {
    const state = core.state.engineState.value;
    if (state === null || state.selection.length > mostParts) return [];
    return core.objects.selected.value
      .filter(({ kind }) => kind !== 'connector')
      .flatMap(({ id }) => core.desk?.engine.bounds(id) ?? [])
      .map((rect) => rectOnCanvas(rect, state.view, core.elements.canvasSize.value));
  }

  /** The one selected object, if the person may change it. */
  const selectedAlone = computed(() => {
    if (!core.phase.mayEdit.value || core.state.engineState.value?.selection.length !== 1)
      return undefined;
    return core.movable.movable.value[0];
  });
  const selectedLined = computed(() => (isLined(selectedAlone.value) ? selectedAlone.value : null));

  /** On the canvas. A plain number, so that a new picture alone changes nothing. */
  const badgeReach = computed(() => {
    const { selection = [], view } = core.state.engineState.value ?? {};
    const chosen = new Set(selection);
    const reaches = core.pads.badges.value
      .filter(({ object }) => chosen.has(object))
      .map(({ object }) => core.desk?.engine.badgeReach(object) ?? 0);
    return Math.max(0, ...reaches) * (view?.zoom ?? 1);
  });
  const nothing: Rect = { x: 0, y: 0, width: 0, height: 0 };

  /** Below the selection, for buttons and plates. A plain number: they depend on where the bar is. */
  const barReach = computed(() => {
    const lined = selectedLined.value;
    const hasButtons =
      core.connecting.ballot.bounds.value !== null || (lined !== null && growsDown(lined));
    return (hasButtons ? withButtonsBelow(nothing) : withPlatesBelow(nothing, badgeReach.value))
      .height;
  });

  return {
    partsOfSelection,
    barReach,
    selectedAlone,
    selectedLined,
    selectedLine: useSelectedLine(core),
  };
}

/** Where a bar finds room beside the one selected connector. */
function useSelectedLine(core: BarSurroundings): ComputedRef<LineRoom | null> {
  const selectedLine = computed<LineRoom | null>(() => {
    const [connector, second] = core.objects.selected.value;
    if (connector?.kind !== 'connector' || second !== undefined) return null;
    return core.state.engineState.value === null
      ? null
      : roomOf(connector, core.state.engineState.value);
  });

  function roomOf(
    connector: ObjectOf<'connector'>,
    state: Pick<EngineState, 'view'>,
  ): LineRoom | null {
    const areas = core.desk?.engine.lineAreas(connector.id) ?? null;
    if (areas === null) return null;
    const { middle, outline } = areas;
    const onCanvas = (rect: Rect): Rect =>
      rectOnCanvas(rect, state.view, core.elements.canvasSize.value);
    const line = core.desk?.engine.bounds(connector.id) ?? middle;
    const ends = endsOf(connector).map(onCanvas);
    return {
      middle: onCanvas(middle),
      outline: onCanvas(outline),
      ends,
      isUpright: line.height > line.width,
    };
  }

  function endsOf({ props: { start: from, end: to } }: ObjectOf<'connector'>): Rect[] {
    return [from, to].flatMap(({ object, x, y }) =>
      object === null ? { x, y, width: 0, height: 0 } : (core.desk?.engine.bounds(object) ?? []),
    );
  }

  return selectedLine;
}
