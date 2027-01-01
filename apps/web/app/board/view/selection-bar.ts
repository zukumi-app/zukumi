import type { Id, Rect } from '@zukumi/model';
import { isWithin } from '~/selection/bar-place';
import { rectOnCanvas } from '~/rounds/visible-rect';
import type { BoardCore } from './core';

export interface BoardBarPart {
  readonly barBounds: ComputedRef<Rect | null>;
  readonly gripBounds: ComputedRef<Rect | null>;
}

/** Where the bar for the selection may appear. */
export function useBoardBar(core: BoardCore): BoardBarPart {
  /** The part of the canvas on which objects can be seen, `null` if a slide that is gone hides all of it. */
  const shownArea = computed<Rect | null>(() => {
    const { value: state } = core.state.engineState;
    const { value: canvas } = core.elements.canvasSize;
    const { shownSlide, slideArea } = core.slide;
    if (shownSlide.value === null || state === null) return { ...canvas, x: 0, y: 0 };
    return slideArea.value === null ? null : rectOnCanvas(slideArea.value, state.view, canvas);
  });
  const isShown = (bounds: Rect): boolean =>
    shownArea.value !== null && isWithin(bounds, shownArea.value);

  /** A preview shows the selected objects elsewhere. */
  const isPreviewed = computed(
    () =>
      core.movable.grid.columns.value !== null ||
      core.arranging.arranging.mode.value !== null ||
      core.figures.placing.value?.isPreviewed.value === true,
  );

  /** Where the selection is, while nothing else is going on. */
  const calmBounds = computed(() => {
    const state = core.state.engineState.value;
    if (
      state?.tool !== 'select' ||
      state.gesture !== 'none' ||
      core.writing.writing.object.value !== null
    ) {
      return null;
    }
    const bounds = state.selectionBounds;
    if (isPreviewed.value || bounds === null) return null;
    // Whoever selects with the keyboard may act on what lies elsewhere, but not on what a slide hides.
    const mayLieElsewhere = state.selectedBy !== 'pointer' && core.slide.shownSlide.value === null;
    return mayLieElsewhere || isShown(bounds) ? bounds : null;
  });

  /** Hidden during a gesture and while a tool waits, it would only be in the way. */
  const barBounds = computed(() => {
    const bounds = calmBounds.value;
    if (bounds === null) return null;
    if (core.phase.mayEdit.value) return core.objects.selected.value.length > 0 ? bounds : null;
    const [only, second] = core.objects.selected.value;
    const isOneNote = only?.kind === 'note' && second === undefined;
    return isOneNote && core.arranging.canReact.value ? bounds : null;
  });

  /** Beside what is selected, also while a pull on it changes the grid. */
  const gripBounds = computed(() => {
    const { canFormGrid = false, selectionBounds = null } = core.state.engineState.value ?? {};
    const isCalm = ['none', 'grid'].includes(core.movable.gesture());
    if (!canFormGrid || !isCalm || isPreviewed.value || selectionBounds === null) return null;
    return isShown(selectionBounds) ? selectionBounds : null;
  });

  return { barBounds, gripBounds };
}

export interface BoardLinePart {
  readonly showsVotesOnly: ComputedRef<boolean>;
  readonly objectWithBar: ShallowRef<Id | null>;
}

/** What stands at a selected connector, and at a note while there is a vote. */
export function useBoardLine(core: BoardCore): BoardLinePart {
  const { props } = core;

  /** Whoever still has votes to give needs nothing else right away, except for leading the workshop. */
  const objectWithBar = shallowRef<Id | null>(null);
  const showsVotesOnly = computed(
    () =>
      props.voting.isOpen.value &&
      props.voting.own.value?.isDone === false &&
      !props.leadsRound &&
      core.connecting.ballot.bounds.value !== null &&
      core.objects.selected.value[0]?.id !== objectWithBar.value,
  );
  return { showsVotesOnly, objectWithBar };
}
