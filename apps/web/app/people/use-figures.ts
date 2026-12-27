import type { Engine } from '@zukumi/engine';
import {
  newObject,
  orderBetween,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectKind,
  type ObjectOf,
  type Operation,
  type Point,
  type Rect,
  isAssignable,
  type Assignable,
} from '@zukumi/model';
import { onScopeDispose, readonly, shallowRef, type Ref } from 'vue';
import { highestOrder } from '../connection/adoption';
import { Arranging, type ArrangingBoard } from '../notes/arranging';
import type { ArrangementPlan } from '../notes/column-plan';
import { assignTo, moveAssignee, type AssigningState } from './assigning';
import {
  assignableTargets,
  cornerAround,
  creationOfFigure,
  dropPerson,
  figureCell,
  figureInFrame,
  figureSize,
  inCell,
  personTargets,
  type Placed,
} from './figure-operations';
import { figuresByPerson } from './figures-by-person';
import { figuresTo, groupPlan, groupsSize, peopleToFrames, type TitledGroup } from './people-plans';

type Frame = ObjectOf<'frame'>;

export interface FiguresBoard extends Omit<ArrangingBoard, 'engine' | 'preview' | 'session'> {
  readonly session:
    | (NonNullable<ArrangingBoard['session']> & {
        /** Others must not be able to tell from a figure where the note is. */
        isHidden(id: Id): boolean;
      })
    | null;
  readonly engine: ArrangingBoard['engine'] &
    Pick<
      Engine,
      | 'bounds'
      | 'dropTargetAt'
      | 'focus'
      | 'freePlace'
      | 'gridPlaces'
      | 'markTarget'
      | 'run'
      | 'select'
    >;
  preview(source: 'arrange' | 'figure', objects: readonly BoardObject[]): void;
}

export interface FiguresSurroundings {
  board(): FiguresBoard | null;
  /** Lies exactly under the canvas. */
  readonly host: Readonly<Ref<HTMLElement | null>>;
  mayEdit(): boolean;
  /** While nobody may be named, figures stand on notes and cards like anywhere else. */
  assigning(): AssigningState;
  /** The person has tried to put somebody in charge on a board that does not want it. */
  refuse(): void;
  /** Selected objects the person may change. */
  chosen(): readonly BoardObject[];
  isFixed(object: BoardObject): boolean;
}

/** A note or card somebody can take care of. */
export interface AssignableObject {
  readonly id: Id;
  readonly name: string;
  readonly assignee: Id | null;
}

export interface Figures {
  /** Takes a person from the header onto the board, for as long as the pointer is down. */
  drag(person: Id, event: PointerEvent): void;
  /** Takes the person in charge off an object, also for as long as the pointer is down. */
  dragOff(object: Id, pointer: PointerPlace): void;
  /** Puts the figure on free space or into a frame, or shows the one that is there. */
  place(person: Id, frame: Id | null): void;
  assign(person: Id | null, objects: readonly Id[]): void;
  /** Whom the person has put in charge of something, the last one first. */
  readonly recent: Readonly<Ref<readonly Id[]>>;
  /** Keeps a person in the hand, so that every click on a note gives it to them. */
  hold(person: Id): void;
  readonly held: Readonly<Ref<Id | null>>;
  /** Gives an object to the person in the hand. */
  giveToHeld(object: Id): void;
  letGo(): void;
  has(person: Id): boolean;
  /** Whether figures are shown where they are not yet. */
  readonly isPreviewed: Readonly<Ref<boolean>>;
  previewAll(people: readonly Id[]): void;
  previewGroups(groups: readonly TitledGroup[]): void;
  /** People by the frame they go to. */
  previewFrames(dealt: ReadonlyMap<Id, readonly Id[]>): void;
  confirm(): Promise<void>;
  close(): void;
}

/** What the page needs to know of a pointer to follow it. */
export type PointerPlace = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;

/** What happens if the person lets go now. */
interface Outcome {
  readonly operations: readonly Operation[];
  /** Selected afterwards. */
  readonly objects: readonly Id[];
  /** The figure in the hand comes first. */
  readonly shown: readonly BoardObject[];
  /** Who is in charge of something afterwards. */
  readonly assignee?: Id;
  readonly isRefused?: boolean;
}

const newId = (): Id => crypto.randomUUID();
/** The own person among them has a place of its own. */
const mostRecent = 5;

/** People on the board as figures, and in charge of notes and cards. */
export function useFigures({
  board,
  host,
  mayEdit,
  assigning,
  refuse,
  chosen,
  isFixed,
}: FiguresSurroundings): Figures {
  const arranging = new Arranging(board);
  const isPreviewed = shallowRef(false);
  let stopDrag: (() => void) | null = null;
  const recent = shallowRef<readonly Id[]>([]);
  const held = shallowRef<Id | null>(null);

  function remember(person: Id | null): void {
    if (person === null) return;
    recent.value = [person, ...recent.value.filter((id) => id !== person)].slice(0, mostRecent);
  }

  function current(): { readonly on: FiguresBoard; readonly view: DocumentView } | null {
    const on = board();
    const view = on?.session?.view;
    return on === null || view === undefined || !mayEdit() ? null : { on, view };
  }

  function show(plan: (view: DocumentView, on: FiguresBoard) => ArrangementPlan | null): void {
    const now = current();
    const shown = now === null ? null : plan(now.view, now.on);
    isPreviewed.value = shown !== null;
    arranging.preview(shown);
  }

  function perform({ on }: { readonly on: FiguresBoard }, placed: Placed): void {
    on.perform([placed.operation], [placed.object], []);
    on.engine.camera.include([placed.object]);
  }

  const mayAssign = (): boolean => assigning() === 'on';

  function drag(person: Id, event: PointerEvent): void {
    letGo();
    const kinds = personTargets.filter((kind) => kind === 'frame' || assigning() !== 'unnamed');
    carry(event, kinds, (target, at, view) => {
      const hand = inHand(person, at, view);
      if (target !== undefined && isAssignable(target)) {
        if (!mayAssign()) {
          const shown = hand === null ? [] : [hand];
          return { operations: [], objects: [], shown, isRefused: true };
        }
        const objects = isChosen(target.id) ? openOnes(chosen()) : [target];
        // The figure stays in the hand, and one on the board stays where it is.
        return {
          operations: assignTo(person, objects),
          objects: objects.map(({ id }) => id),
          shown: hand === null ? [] : [hand],
          assignee: person,
        };
      }
      const { object, operation } = dropPerson(person, target, at, view, newId);
      const figure = asShown(operation, view);
      return { operations: [operation], objects: [object], shown: figure === null ? [] : [figure] };
    });
  }

  const isChosen = (object: Id): boolean => chosen().some(({ id }) => id === object);

  /** What only this person sees keeps nobody in charge. */
  function openOnes(objects: readonly BoardObject[]): Assignable[] {
    return objects.filter(
      (object): object is Assignable =>
        isAssignable(object) && board()?.session?.isHidden(object.id) !== true,
    );
  }

  function dragOff(object: Id, pointer: PointerPlace): void {
    if (assigning() === 'unnamed') return;
    carry(pointer, assignableTargets, (target, at, view) => {
      const from = view.get(object);
      // Somebody else may have changed it meanwhile.
      if (from === undefined || !isAssignable(from) || from.props.assignee === null) return null;
      const onto = target !== undefined && isAssignable(target) ? target : null;
      // Nobody gets anything new, but the name can go back to where it was.
      if (onto !== null && onto.id !== object && !mayAssign()) return null;
      const operations = moveAssignee(from, onto);
      const [released] = operations;
      return {
        operations,
        objects: [onto?.id ?? object],
        shown: [
          inHand(from.props.assignee, at, view),
          released === undefined ? null : asShown(released, view),
        ].filter((each) => each !== null),
      };
    });
  }

  /** Null while the pointer is not over the canvas. */
  function belowPointer(
    { clientX, clientY }: PointerPlace,
    kinds: readonly ObjectKind[],
  ): { target: BoardObject | undefined; at: Point; view: DocumentView } | null {
    const now = current();
    const box = host.value?.getBoundingClientRect();
    const isOver = host.value?.contains(document.elementFromPoint(clientX, clientY));
    if (now === null || box === undefined || isOver !== true) return null;
    const pointer = { x: clientX - box.x, y: clientY - box.y };
    const { object, at } = now.on.engine.dropTargetAt(pointer, kinds);
    return { target: object === null ? undefined : now.view.get(object), at, view: now.view };
  }

  function showInHand(target: BoardObject | null, objects: readonly BoardObject[]): void {
    board()?.engine.markTarget(target?.id ?? null);
    board()?.preview('figure', objects);
  }

  /** The figure in the hand goes along with the pointer. A finger has none to go along with. */
  function followHeld(next: PointerEvent): void {
    const person = held.value;
    if (person === null || next.pointerType === 'touch') return;
    const below = belowPointer(next, assignableTargets);
    // Over a note the frame around it says enough, and its words stay readable.
    const isFree = below !== null && below.target === undefined;
    const hand = isFree ? inHand(person, below.at, below.view) : null;
    showInHand(below?.target ?? null, hand === null ? [] : [hand]);
  }

  function hold(person: Id): void {
    const now = current();
    if (now === null || !mayAssign()) return;
    stopDrag?.();
    held.value = person;
    const { engine } = now.on;
    // Nothing that was selected before is meant by the clicks that follow.
    engine.select([]);
    engine.run({ type: 'pick_objects', on: true });
    engine.focus();
    globalThis.addEventListener('pointermove', followHeld);
  }

  function letGo(): void {
    if (held.value === null) return;
    held.value = null;
    globalThis.removeEventListener('pointermove', followHeld);
    board()?.engine.run({ type: 'pick_objects', on: false });
    showInHand(null, []);
  }

  function giveToHeld(object: Id): void {
    const now = current();
    const target = now?.view.get(object);
    if (now === null || target === undefined || held.value === null || isFixed(target)) return;
    const operations = mayAssign() ? assignTo(held.value, openOnes([target])) : [];
    if (operations.length === 0) return;
    now.on.perform(operations, [], []);
    remember(held.value);
  }

  /** Follows the pointer until it is up. What happens then depends on what is below it. */
  function carry(
    begun: PointerPlace,
    kinds: readonly ObjectKind[],
    outcomeOf: (target: BoardObject | undefined, at: Point, view: DocumentView) => Outcome | null,
  ): void {
    stopDrag?.();
    if (current() === null) return;
    const { pointerId } = begun;
    /** Null while the pointer is not over the canvas. */
    let outcome: Outcome | null = null;

    function follow(next: PointerPlace): void {
      if (next.pointerId !== pointerId) return;
      const below = belowPointer(next, kinds);
      outcome = below === null ? null : outcomeOf(below.target, below.at, below.view);
      const isTaken = outcome !== null && outcome.isRefused !== true;
      showInHand(isTaken ? (below?.target ?? null) : null, outcome?.shown ?? []);
    }
    /** Firefox never tells that the button was let go outside of the window. */
    function move(next: PointerEvent): void {
      if (next.pointerId === pointerId && next.buttons === 0) stop();
      else follow(next);
    }
    function clear(): void {
      outcome = null;
      showInHand(null, []);
    }
    function drop(next: PointerEvent): void {
      if (next.pointerId !== pointerId) return;
      follow(next);
      const [now, chosen] = [current(), outcome];
      stop();
      if (chosen?.isRefused === true) refuse();
      if (now !== null && chosen !== null && chosen.operations.length > 0) {
        now.on.perform(chosen.operations, chosen.objects, []);
        remember(chosen.assignee ?? null);
      }
    }
    function cancel(next: KeyboardEvent): void {
      if (next.key !== 'Escape') return;
      next.stopPropagation();
      stop();
    }
    function stop(): void {
      clear();
      stopDrag = null;
      globalThis.removeEventListener('pointermove', move);
      globalThis.removeEventListener('pointerup', drop);
      globalThis.removeEventListener('pointercancel', stop);
      globalThis.removeEventListener('keydown', cancel, { capture: true });
    }
    stopDrag = stop;
    globalThis.addEventListener('pointermove', move);
    globalThis.addEventListener('pointerup', drop);
    globalThis.addEventListener('pointercancel', stop);
    globalThis.addEventListener('keydown', cancel, { capture: true });
    follow(begun);
  }

  function takenIn(frame: Id, without: ReadonlySet<Id>): Rect[] {
    const now = current();
    if (now === null) return [];
    return [...now.view.ids()].flatMap((id) => {
      const isInside = now.view.get(id)?.props.parent === frame && !without.has(id);
      const isUnseen = now.on.session?.isHidden(id) === true;
      return isInside && !isUnseen ? (now.on.engine.bounds(id) ?? []) : [];
    });
  }

  function place(person: Id, frame: Id | null): void {
    const now = current();
    if (now === null) return;
    const known = figuresByPerson(now.view).get(person);
    const target = frame === null ? undefined : now.view.get(frame);
    if (target?.kind === 'frame') {
      const taken = takenIn(target.id, new Set(known === undefined ? [] : [known.id]));
      perform(now, figureInFrame(person, target, taken, now.view, newId));
    } else if (known === undefined) {
      const corner = now.on.engine.freePlace(figureCell);
      const middle = {
        x: corner.x + figureCell.width / 2,
        y: corner.y + figureSize.height / 2,
      };
      perform(now, dropPerson(person, undefined, middle, now.view, newId));
    } else {
      now.on.engine.camera.include([known.id]);
    }
  }

  onScopeDispose(() => {
    stopDrag?.();
    letGo();
  });

  return {
    drag,
    dragOff,
    place,
    assign: (person, objects) => {
      const now = current();
      const isAllowed = person === null ? assigning() !== 'unnamed' : mayAssign();
      if (now === null || !isAllowed) return;
      const operations = assignTo(
        person,
        openOnes(objects.flatMap((id) => now.view.get(id) ?? [])),
      );
      if (operations.length === 0) return;
      now.on.perform(operations, objects, []);
      remember(person);
    },
    recent: readonly(recent),
    hold,
    held: readonly(held),
    giveToHeld,
    letGo,
    has: (person) => {
      const view = board()?.session?.view;
      return view !== undefined && figuresByPerson(view).has(person);
    },
    previewAll: (people) => {
      show((view, { engine }) => {
        const known = figuresByPerson(view);
        const missing = people.filter((id) => !known.has(id));
        const spots = engine.gridPlaces(figureCell, missing.length);
        const places = missing.map((id, index): [Id, Point & { parent: null }] => [
          id,
          { ...inCell(spots[index] ?? { x: 0, y: 0 }), parent: null },
        ]);
        return figuresTo(new Map(places), { view, newId });
      });
    },
    previewGroups: (groups) => {
      show((view) =>
        groups.length === 0
          ? null
          : groupPlan(groups, arranging.freePlace(groupsSize(groups)), { view, newId }),
      );
    },
    previewFrames: (dealt) => {
      show((view) => {
        const byFrame = [...dealt].flatMap(([id, people]): [Frame, readonly Id[]][] => {
          const frame = view.get(id);
          return frame?.kind === 'frame' ? [[frame, people]] : [];
        });
        if (byFrame.length === 0) return null;
        return peopleToFrames(new Map(byFrame), takenIn, { view, newId });
      });
    },
    isPreviewed: readonly(isPreviewed),
    confirm: async () => {
      await arranging.confirm();
      isPreviewed.value = false;
    },
    close: () => {
      arranging.giveUp();
      isPreviewed.value = false;
    },
  };
}

/** A figure that never comes to the board. */
function inHand(person: Id, at: Point, view: DocumentView): BoardObject | null {
  const place = { ...cornerAround(at), parent: null };
  const order = orderBetween(highestOrder(view), null);
  return newObject(creationOfFigure('figure-in-hand', person, place, order), null, 0);
}

/** The object as it will be after the change. */
function asShown(operation: Operation, view: DocumentView): BoardObject | null {
  if (operation.op === 'create') return newObject(operation, null, 0);
  const before = operation.op === 'set' ? view.get(operation.object) : undefined;
  if (before === undefined || operation.op !== 'set') return null;
  return { ...before, props: { ...before.props, ...operation.props } } as BoardObject;
}
