import type { Intent } from '@zukumi/engine';
import { type Id, type Point, isAssignable } from '@zukumi/model';
import { shortTextOr } from '~/announce/describe-change';
import { useAskAgain } from '~/loading/use-ask-again';
import { untilLoaded } from '~/loading/retry';
import { isFixed } from '~/selection/fixed';
import { areSameFigures, shownFigures, type Shown } from '~/people/shown-figures';
import { assignedCounts } from '~/people/assigning';
import type { AssignableObject, Figures } from '~/people/use-figures';
import { loadEngineParts } from '../engine-parts';
import type { BoardCore } from './core';

export interface BoardFiguresPart {
  readonly placing: ShallowRef<Figures | null>;
  readonly figures: ComputedRef<Shown>;
  readonly prepareFigures: () => Promise<void>;
}

/** Who stands on the board. */
export function useBoardFigures(core: BoardCore): BoardFiguresPart {
  const { props } = core;

  /** Who stands on the board, pale while they are away. */
  const figures = computed<Shown>((before = new Map()) => {
    toValue(core.naming.peopleRevision);
    const view = core.objects.boardView.value;
    if (view === null) return before;
    if (props.incognito !== null) return new Map();
    const shown = shownFigures(
      view,
      core.arranging.presentPeople.value,
      (account) => core.naming.people.find(account),
      {
        name: core.tellers.personName,
        away: core.tellers.text('board.describe.away'),
      },
    );
    return areSameFigures(before, shown) ? before : shown;
  });

  watch(figures, (shown) => core.desk?.engine.update({ figures: shown }));

  /** `null` until the code for it has loaded, which is as early as that of the panel for it. */
  const placing = shallowRef<Figures | null>(null);
  const scope = getCurrentScope();
  const loadFigures = untilLoaded(async () => {
    const [loaded] = await Promise.all([import('~/people/use-figures'), loadEngineParts()]);
    return loaded;
  }, useAskAgain());

  async function prepareFigures(): Promise<void> {
    const { useFigures } = await loadFigures();
    placing.value =
      scope?.run(() =>
        useFigures({
          board: () => core.desk,
          host: core.elements.host,
          mayEdit: () => core.phase.mayEdit.value,
          assigning: () => core.naming.assigningState.value,
          refuse: core.naming.explainAssigning,
          chosen: () => core.movable.movable.value,
          isFixed: (object) => isFixed(object, core.habits.mayProtect.value),
        }),
      ) ?? null;
  }

  return { placing, figures, prepareFigures };
}

export interface BoardAssigningPart {
  readonly heldPerson: ComputedRef<{ name: string | null } | null>;
  readonly assignable: ComputedRef<AssignableObject | null>;
  readonly counts: ComputedRef<ReadonlyMap<string, number> | null>;
}

/** Who takes care of what. */
export function useBoardAssigning(core: BoardCore): BoardAssigningPart {
  const { assigningState } = core.naming;

  /** The one note or card somebody could take care of. */
  const assignable = computed<AssignableObject | null>(() => {
    if (assigningState.value === 'unnamed') return null;
    const [only, second] = core.movable.movable.value;
    if (second !== undefined || only === undefined || !isAssignable(only)) return null;
    const { assignee } = only.props;
    // Then there is only somebody to take off.
    if (assigningState.value === 'off' && assignee === null) return null;
    const name = shortTextOr(only, core.tellers.text(`kind.${only.kind}`));
    return { id: only.id, name, assignee };
  });

  /** How much each person takes care of, null while nobody can be put in charge. */
  const counts = computed(() => {
    toValue(core.state.revision);
    const mayCount = assigningState.value === 'on' && core.objects.boardView.value !== null;
    return mayCount ? assignedCounts(core.objects.boardView.value) : null;
  });

  /** Whom every click on a note gives it to. */
  const heldPerson = computed(() => {
    toValue(core.naming.peopleRevision);
    const held = core.figures.placing.value?.held.value ?? null;
    return held === null
      ? null
      : { name: held === core.pads.ownId.value ? null : core.naming.nameOf(held) };
  });

  watch(
    () => core.phase.mayEdit.value && assigningState.value === 'on',
    (isAllowed) => {
      if (!isAllowed) core.figures.placing.value?.letGo();
    },
  );

  return { heldPerson, assignable, counts };
}

export interface BoardHoldingPart {
  readonly askWhoTakesCare: (at: Point) => void;
  readonly letGo: () => void;
  readonly takeOff: (intent: Extract<Intent, { type: 'take_assignee' }>) => void;
  readonly hold: (person: Id) => void;
}

/** Gives notes to people, one after the other. */
export function useBoardHolding(core: BoardCore): BoardHoldingPart {
  function hold(person: Id): void {
    core.tools.chooseTool('select');
    core.figures.placing.value?.hold(person);
  }

  function letGo(): void {
    core.figures.placing.value?.letGo();
    core.desk?.engine.focus();
  }

  function askWhoTakesCare(at: Point): void {
    const objects = core.movable.movable.value
      .filter((object) => isAssignable(object) && !core.objects.isHidden(object.id))
      .map(({ id }) => id);
    if (objects.length > 0) core.state.assigning.value = { at, objects };
  }

  /** The person pulls the name off, and the figure follows the pointer from now on. */
  function takeOff({ object, pointer, at }: Extract<Intent, { type: 'take_assignee' }>): void {
    const box = core.elements.host.value?.getBoundingClientRect();
    if (box === undefined) return;
    core.figures.placing.value?.dragOff(object, {
      pointerId: pointer,
      clientX: box.x + at.x,
      clientY: box.y + at.y,
    });
  }

  return { askWhoTakesCare, letGo, takeOff, hold };
}
