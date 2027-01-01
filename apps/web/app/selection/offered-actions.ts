import { isAssignable, isVeiled, type Assignable, type BoardObject, type Id } from '@zukumi/model';
import { offeredArranging } from '../arrange/offered';
import { canBeCleared } from '../clearing/offered';
import { offeredForConnectors } from '../connectors/offered-lines';
import { areFree, isInCharge } from '../people/changing-assignee';
import type { HidingAction } from '../withheld/offered-hiding';
import { offeredConversions } from './convert';
import { canUnlock } from './unlocking';
import { offeredSizes } from './font-sizes';
import { canBend } from './measures';
import type { ObjectAction } from './object-action';

/** What decides about the actions a person can choose from. */
export interface ActionSituation {
  readonly selected: readonly BoardObject[];
  /** Those of them that can be changed. */
  readonly free: readonly BoardObject[];
  readonly mayEdit: boolean;
  readonly mayProtect: boolean;
  readonly mayClear: boolean;
  readonly keepsInfo: boolean;
  readonly isAssigning: boolean;
  readonly own: Id | null;
  readonly hiding: HidingAction | null;
  readonly hasCopiedStyle: boolean;
  isHidden: (object: Id) => boolean;
}

export function offeredActions(situation: ActionSituation): ReadonlySet<ObjectAction> {
  // Others would hear of a hidden note by a link, a report, or an object that takes its place.
  const isOpen = !situation.selected.some(({ id }) => situation.isHidden(id));
  const isFree = situation.mayEdit && situation.free.length > 0;
  return new Set<ObjectAction>([
    ...forReading(situation, isOpen),
    ...forKeeping(situation, isFree),
    ...(isFree ? forChanging(situation, isOpen) : []),
  ]);
}

function when(isOffered: boolean, ...actions: readonly ObjectAction[]): readonly ObjectAction[] {
  return isOffered ? actions : [];
}

function forReading(
  { selected, mayEdit, keepsInfo }: ActionSituation,
  isOpen: boolean,
): readonly ObjectAction[] {
  const hasSome = selected.length > 0;
  const isSingle = selected.length === 1 && isOpen;
  return [
    ...when(hasSome, 'copy', 'select_similar'),
    ...when(isSingle, 'copy_link', 'report'),
    ...when(isSingle && keepsInfo, 'info'),
    ...when(mayEdit, 'paste'),
    ...when(hasSome && mayEdit, 'copy_style', 'duplicate'),
  ];
}

/** What holds objects as they are, hides them or empties them. */
function forKeeping(
  { selected, mayEdit, mayProtect, mayClear, hiding }: ActionSituation,
  isFree: boolean,
): readonly ObjectAction[] {
  const canProtect = selected.length > 0 && mayProtect && !selected.some(isVeiled);
  const isProtected = selected.every(({ props }) => props.protected);
  return [
    ...when(
      mayEdit && !isFree && selected.some((object) => canUnlock(object, mayProtect)),
      'unlock',
    ),
    ...when(canProtect, isProtected ? 'unprotect' : 'protect'),
    ...(hiding === null ? [] : [hiding]),
    ...when(mayEdit && mayClear && selected.some(canBeCleared), 'clear_contents'),
  ];
}

function forChanging(situation: ActionSituation, isOpen: boolean): readonly ObjectAction[] {
  const { selected, free, hasCopiedStyle } = situation;
  return [
    ...forAssigning(situation),
    'cut',
    ...when(hasCopiedStyle, 'paste_style'),
    ...offeredArranging(free).filter((each) => isOpen || each !== 'stack'),
    ...(isOpen ? offeredConversions(free) : []),
    ...offeredSizes(free),
    ...offeredForConnectors(free),
    ...when(hasMeasures(selected), 'measures'),
    ...when(selected.length === 1 && selected.every(canBend), 'bend'),
  ];
}

function forAssigning(situation: ActionSituation): readonly ObjectAction[] {
  const { own, isAssigning } = situation;
  const objects = assignableOf(situation);
  if (own === null || objects.length === 0) return [];
  if (!isAssigning) return areFree(objects) ? [] : ['unassign'];
  return ['assign', isInCharge(own, objects) ? 'release_me' : 'assign_me'];
}

/** Notes and cards others see as well. What only this person sees keeps nobody in charge. */
export function assignableOf({
  free,
  isHidden,
}: Pick<ActionSituation, 'free' | 'isHidden'>): readonly Assignable[] {
  return free.filter(isAssignable).filter(({ id }) => !isHidden(id));
}

/** The way of a connector follows from its ends. */
function hasMeasures([only, second]: readonly BoardObject[]): boolean {
  return only !== undefined && second === undefined && only.kind !== 'connector';
}
