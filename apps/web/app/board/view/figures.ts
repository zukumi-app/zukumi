import type { Figure, Intent } from '@zukumi/engine';
import { assigneesOf, isAssignable, type Id, type Point } from '@zukumi/model';
import { shortTextOr } from '~/announce/describe-change';
import type { LaterCode } from '~/loading/later-code';
import { isFixed } from '~/selection/fixed';
import { portraitOf } from '~/people/person-pictures';
import { areSameFigures, figureInFile, shownFigures, type Shown } from '~/people/shown-figures';
import { assignedCounts } from '~/people/assigning';
import { useLaterFigures } from '~/people/later-figures';
import type { AssignableObject, Figures } from '~/people/use-figures';
import type { BoardCore } from './core';

export interface BoardFiguresPart {
  readonly placing: LaterCode<Figures>['code'];
  /** Does what the person has chosen, if need be as soon as the code for it is there. */
  readonly whenPlacing: LaterCode<Figures>['whenThere'];
  readonly figures: ComputedRef<Shown>;
  /** For everything that leaves the house. */
  readonly figureInExport: (person: Id) => Figure | null;
  readonly prepareFigures: () => Promise<void>;
}

/** Who stands on the board. */
export function useBoardFigures(core: BoardCore): BoardFiguresPart {
  const { props } = core;

  /** Everybody the board shows, nobody while nobody may be named. */
  const figures = computed<Shown>((before = new Map()) => {
    toValue(core.naming.peopleRevision);
    const view = core.objects.boardView.value;
    if (view === null) return before;
    if (props.incognito !== null) return new Map();
    const shown = shownFigures(
      view,
      core.arranging.presentPeople.value,
      (account) => core.naming.people.find(account),
      { nameOf: core.tellers.personName, portraitOf },
    );
    return areSameFigures(before, shown) ? before : shown;
  });

  watch(figures, (shown) => core.desk?.engine.update({ figures: shown }));

  /** `null` until the code for it has loaded, which is as early as that of the panel for it. */
  const {
    code: placing,
    whenThere: whenPlacing,
    start: prepareFigures,
  } = useLaterFigures({
    board: () => core.desk,
    host: core.elements.host,
    mayEdit: () => core.phase.mayEdit.value,
    assigning: () => core.naming.assigningState.value,
    chosen: () => core.movable.movable.value,
    isFixed: (object) => isFixed(object, core.habits.mayProtect.value),
  });

  const figureInExport = (person: Id): Figure | null => figureInFile(figures.value.get(person));

  return { placing, whenPlacing, figures, figureInExport, prepareFigures };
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
    const assignees = assigneesOf(only);
    // Then there is only somebody to take off.
    if (assigningState.value === 'off' && assignees.length === 0) return null;
    const name = shortTextOr(only, core.tellers.text(`kind.${only.kind}`));
    return { id: only.id, name, assignees };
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
  readonly assign: Figures['assign'];
  readonly release: Figures['release'];
}

/** Gives notes to people, one after the other. */
export function useBoardHolding(core: BoardCore): BoardHoldingPart {
  function hold(person: Id): void {
    core.tools.chooseTool('select');
    core.figures.whenPlacing((placing) => {
      placing.hold(person);
    });
  }

  const assign: Figures['assign'] = (person, objects) => {
    core.figures.whenPlacing((placing) => {
      placing.assign(person, objects);
    });
  };

  const release: Figures['release'] = (person, objects) => {
    core.figures.whenPlacing((placing) => {
      placing.release(person, objects);
    });
  };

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
  function takeOff({
    object,
    person,
    pointer,
    at,
  }: Extract<Intent, { type: 'take_assignee' }>): void {
    const box = core.elements.host.value?.getBoundingClientRect();
    if (box === undefined) return;
    core.figures.placing.value?.dragOff(person, object, {
      pointerId: pointer,
      clientX: box.x + at.x,
      clientY: box.y + at.y,
    });
  }

  return { askWhoTakesCare, letGo, takeOff, hold, assign, release };
}
