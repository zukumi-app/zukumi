import {
  isAssignable,
  newObject,
  type Assignable,
  type BoardObject,
  type CreateOperation,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Operation,
  type Point,
} from '@zukumi/model';
import { withoutAssignee } from '@zukumi/model/service';
import { onScopeDispose, readonly, shallowRef, type Ref } from 'vue';
import { Arranging } from '../notes/arranging';
import type { ArrangementPlan } from '../notes/column-plan';
import { assignTo, isInCharge, moveAssignee, release } from './changing-assignee';
import { Carrying, type Outcome } from './carrying';
import {
  FigureGround,
  type FiguresBoard,
  type FiguresSurroundings,
  type PointerPlace,
} from './figure-ground';
import { inHand } from './figure-in-hand';
import {
  assignableTargets,
  dropPerson,
  figureCell,
  figureInFrame,
  figureSize,
  inCell,
  personTargets,
} from './figure-operations';
import { figuresByPerson } from './figures-by-person';
import { HeldPerson } from './held-person';
import { figuresTo, groupPlan, groupsSize, peopleToFrames, type TitledGroup } from './people-plans';

type Frame = ObjectOf<'frame'>;

/** A note or card somebody can take care of. */
export interface AssignableObject {
  readonly id: Id;
  readonly name: string;
  /** Everybody who takes care of it already. */
  readonly assignees: readonly Id[];
}

export interface Figures {
  /** Takes a person from the header onto the board, for as long as the pointer is down. */
  drag: (person: Id, event: PointerPlace) => void;
  /** Takes one person in charge off an object, also for as long as the pointer is down. */
  dragOff: (person: Id, object: Id, pointer: PointerPlace) => void;
  /** Puts a new figure on free space or into a frame. */
  place: (person: Id, frame: Id | null) => void;
  /** Puts the person in charge of the objects as well. */
  assign: (person: Id, objects: readonly Id[]) => void;
  /** Takes one person off the objects, or everybody. */
  release: (person: Id | null, objects: readonly Id[]) => void;
  /** Whom the person has put in charge of something, the last one first. */
  readonly recent: Readonly<Ref<readonly Id[]>>;
  /** Keeps a person in the hand, so that every click on a note gives it to them. */
  hold: (person: Id) => void;
  readonly held: Readonly<Ref<Id | null>>;
  /** Gives an object to the person in the hand. */
  giveToHeld: (object: Id) => void;
  letGo: () => void;
  /** Whether figures are shown where they are not yet. */
  readonly isPreviewed: Readonly<Ref<boolean>>;
  previewAll: (people: readonly Id[]) => void;
  previewGroups: (groups: readonly TitledGroup[]) => void;
  /** People by the frame they go to. */
  previewFrames: (dealt: ReadonlyMap<Id, readonly Id[]>) => void;
  confirm: () => Promise<void>;
  close: () => void;
}

const newId = (): Id => crypto.randomUUID();

/** People on the board as figures, and in charge of notes and cards. */
export function useFigures(surroundings: FiguresSurroundings): Figures {
  const ground = new FigureGround(surroundings);
  const carrying = new Carrying(ground);
  const person = new HeldPerson(ground);
  onScopeDispose(() => {
    carrying.stop();
    person.letGo();
  });

  return {
    ...waysToDrag(ground, carrying, person),
    ...waysToAssign(ground),
    recent: ground.recent,
    hold: (id) => {
      person.hold(id, () => {
        carrying.stop();
      });
    },
    held: person.held,
    giveToHeld: (object) => {
      person.give(object);
    },
    letGo: () => {
      person.letGo();
    },
    ...usePreviews(ground, surroundings.board),
  };
}

function waysToDrag(
  ground: FigureGround,
  carrying: Carrying,
  held: HeldPerson,
): Pick<Figures, 'drag' | 'dragOff'> {
  return {
    drag: (person, event) => {
      held.letGo();
      const kinds = personTargets.filter((kind) => kind === 'frame' || ground.mayAssign());
      carrying.begin(event, kinds, (target, at, view) =>
        target !== undefined && isAssignable(target)
          ? onAssignable(ground, person, target, inHand(person, at, view))
          : onBoard(person, target, at, view),
      );
    },
    dragOff: (person, object, pointer) => {
      if (!ground.mayName()) return;
      carrying.begin(pointer, assignableTargets, (target, at, view) =>
        offObject(ground, { person, object }, target, { at, view }),
      );
    },
  };
}

/** The figure stays in the hand. */
function onAssignable(
  ground: FigureGround,
  person: Id,
  target: Parameters<FigureGround['meantBy']>[0],
  hand: BoardObject | null,
): Outcome {
  const shown = hand === null ? [] : [hand];
  const objects = ground.meantBy(target);
  return {
    operations: assignTo(person, objects),
    objects: objects.map(({ id }) => id),
    shown,
    assignee: person,
  };
}

function onBoard(
  person: Id,
  target: BoardObject | undefined,
  at: Point,
  view: DocumentView,
): Outcome {
  const creation = dropPerson(person, target, at, { view, newId });
  const figure = newObject(creation, null, 0);
  return {
    operations: [creation],
    objects: [creation.object],
    shown: figure === null ? [] : [figure],
  };
}

function offObject(
  ground: FigureGround,
  { person, object }: { readonly person: Id; readonly object: Id },
  target: BoardObject | undefined,
  { at, view }: { readonly at: Point; readonly view: DocumentView },
): Outcome | null {
  const from = view.get(object);
  // Somebody else may have changed it meanwhile.
  if (from === undefined || !isAssignable(from) || !isInCharge(person, [from])) return null;
  const onto = assignableOr(target);
  // Nobody gets anything new, but the name can go back to where it was.
  if (onto !== null && onto.id !== object && !ground.mayAssign()) return null;
  const operations = moveAssignee(person, from, onto);
  // Without the name that has been pulled off, unless it goes back to where it was.
  const leftBehind = operations.length === 0 ? null : withoutAssignee(from, person);
  const shown = [inHand(person, at, view), leftBehind];
  return {
    operations,
    objects: [onto?.id ?? object],
    shown: shown.filter((each) => each !== null),
  };
}

function assignableOr(target: BoardObject | undefined): Assignable | null {
  return target !== undefined && isAssignable(target) ? target : null;
}

function waysToAssign(ground: FigureGround): Pick<Figures, 'place' | 'assign' | 'release'> {
  const change = (
    objects: readonly Id[],
    operationsFor: (known: readonly Assignable[]) => readonly Operation[],
  ): boolean => {
    const now = ground.current();
    if (now === null) return false;
    const known = objects.flatMap((id) => now.view.get(id) ?? []);
    const operations = operationsFor(ground.openOnes(known));
    if (operations.length > 0) now.on.perform(operations, objects, []);
    return operations.length > 0;
  };
  return {
    place: (person, frame) => {
      placeFigure(ground, person, frame);
    },
    assign: (person, objects) => {
      if (!ground.mayAssign()) return;
      if (change(objects, (known) => assignTo(person, known))) ground.remember(person);
    },
    release: (person, objects) => {
      if (ground.mayName()) change(objects, (known) => release(person, known));
    },
  };
}

function placeFigure(ground: FigureGround, person: Id, frame: Id | null): void {
  const now = ground.current();
  if (now === null) return;
  const { on, view } = now;
  const target = frame === null ? undefined : view.get(frame);
  if (target?.kind === 'frame') {
    const taken = ground.takenIn(target.id, new Set());
    putDown(on, figureInFrame(person, target, taken, { view, newId }));
  } else {
    const corner = on.engine.freePlace(figureCell);
    const middle = { x: corner.x + figureCell.width / 2, y: corner.y + figureSize.height / 2 };
    putDown(on, dropPerson(person, undefined, middle, { view, newId }));
  }
}

function putDown(on: FiguresBoard, creation: CreateOperation): void {
  on.perform([creation], [creation.object], []);
  on.engine.camera.include([creation.object]);
}

function usePreviews(
  ground: FigureGround,
  board: FiguresSurroundings['board'],
): Pick<
  Figures,
  'previewAll' | 'previewGroups' | 'previewFrames' | 'isPreviewed' | 'confirm' | 'close'
> {
  const arranging = new Arranging(board);
  const isPreviewed = shallowRef(false);

  function show(plan: (view: DocumentView, on: FiguresBoard) => ArrangementPlan | null): void {
    const now = ground.current();
    const shown = now === null ? null : plan(now.view, now.on);
    isPreviewed.value = shown !== null;
    arranging.preview(shown);
  }

  return {
    previewAll: (people) => {
      show((view, { engine }) => allOnGrid(people, view, engine));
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
        const takenIn = (frame: Id, without: ReadonlySet<Id>) => ground.takenIn(frame, without);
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

/** Everybody without a figure gets one on free space. */
function allOnGrid(
  people: readonly Id[],
  view: DocumentView,
  engine: FiguresBoard['engine'],
): ArrangementPlan {
  const known = figuresByPerson(view);
  const missing = people.filter((id) => !known.has(id));
  const spots = engine.gridPlaces(figureCell, missing.length);
  const places = missing.map((id, index): [Id, Point & { parent: null }] => [
    id,
    { ...inCell(spots[index] ?? { x: 0, y: 0 }), parent: null },
  ]);
  return figuresTo(new Map(places), { view, newId });
}
