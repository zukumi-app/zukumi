import {
  recordOf,
  keysOf,
  styleOf,
  type Assignable,
  type BoardObject,
  type Id,
  type Operation,
  type Point,
  type Style,
} from '@zukumi/model';
import { computed, onScopeDispose, shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import { canReverse } from '../connectors/offered';
import { stackUp } from '../kinds/stack/stack-operations';
import { assignTo, release } from '../people/changing-assignee';
import type { ActionDesk, ActionSurroundings } from './action-surroundings';
import { convertOperations } from './convert';
import { isFixed } from './fixed';
import { freeSizes } from './font-sizes';
import {
  arrangeCommands,
  connectorCommands,
  type ArrangeAction,
  type ConnectorAction,
  type ObjectAction,
} from './object-action';
import { ObjectClipboard } from './object-clipboard';
import { assignableOf, offeredActions } from './offered-actions';
import { styleOperations } from './shared-style';
import { similarTo } from './similar';

export interface ObjectActions {
  offered: ComputedRef<ReadonlySet<ObjectAction>>;
  /** Offered as well, but without an effect on this selection. */
  idle: ComputedRef<ReadonlySet<ObjectAction>>;
  act: (action: ObjectAction) => void;
  duplicate: (objects: readonly BoardObject[], by: Point) => Promise<void>;
}

/** What each action does once it is known to be offered. */
type Steps<Action extends ObjectAction> = Readonly<Record<Action, () => void>>;
type CommandAction = ArrangeAction | ConnectorAction | 'even_sizes';
type ClipboardAction = 'copy' | 'cut' | 'duplicate' | 'paste';
type AskingAction =
  | 'assign'
  | 'bend'
  | 'clear_contents'
  | 'copy_link'
  | 'grid'
  | 'hide_from_others'
  | 'info'
  | 'measures'
  | 'report'
  | 'show_to_others';
type ChangingAction = Exclude<ObjectAction, AskingAction | ClipboardAction | CommandAction>;

/** One command does both. */
const opposite: Readonly<Partial<Record<ObjectAction, ObjectAction>>> = {
  assign_me: 'release_me',
  hide_from_others: 'show_to_others',
  lock: 'unlock',
  protect: 'unprotect',
};

/** What a person can do with the selected objects apart from moving and colouring them. */
export function useObjectActions(surroundings: ActionSurroundings): ObjectActions {
  const { desk, selected, mayEdit, mayProtect, isHidden } = surroundings;
  const copiedStyle = shallowRef<Style | null>(null);
  const free = computed(() =>
    selected.value.filter((object) => !isFixed(object, mayProtect.value)),
  );
  const offered = computed(() =>
    offeredActions({
      selected: selected.value,
      free: free.value,
      mayEdit: mayEdit.value,
      mayProtect: mayProtect.value,
      mayClear: surroundings.mayClear.value,
      keepsInfo: surroundings.keepsInfo.value,
      isAssigning: surroundings.isAssigning.value,
      own: surroundings.own.value,
      hiding: surroundings.hiding.value,
      hasCopiedStyle: copiedStyle.value !== null,
      isHidden,
    }),
  );
  const clipboard = new ObjectClipboard(surroundings);
  const steps: Steps<ObjectAction> = {
    ...commandSteps(desk),
    ...askingSteps(surroundings),
    ...clipboardSteps(surroundings, clipboard),
    ...changingSteps(surroundings, free, copiedStyle),
  };
  listenToClipboard(clipboard, {
    mayCut: () => offered.value.has('cut'),
    remove: surroundings.remove,
  });

  return {
    offered,
    idle: computed(() => new Set<ObjectAction>(canReverse(free.value) ? [] : ['reverse'])),
    act: (wanted) => {
      const back = opposite[wanted];
      const action = back !== undefined && offered.value.has(back) ? back : wanted;
      if (offered.value.has(action)) steps[action]();
    },
    duplicate: (objects, by) => clipboard.duplicate(objects, by),
  };
}

function commandSteps(desk: () => ActionDesk | null): Steps<CommandAction> {
  const connecting = recordOf(keysOf(connectorCommands), (name) => (): void => {
    desk()?.engine.run(connectorCommands[name]);
  });
  const choosing = recordOf(
    ['choose_caption', 'choose_start', 'choose_end'] as const,
    (name) => (): void => {
      connecting[name]();
      // The arrow keys belong to the board.
      desk()?.engine.focus();
    },
  );
  return {
    ...recordOf(keysOf(arrangeCommands), (name) => (): void => {
      desk()?.engine.run(arrangeCommands[name]);
    }),
    ...connecting,
    ...choosing,
    even_sizes: () => {
      desk()?.engine.run({ type: 'even_font_sizes' });
    },
  };
}

/** The person has to decide something else first, or only wants to see something. */
function askingSteps(surroundings: ActionSurroundings): Steps<AskingAction> {
  const { selected, askToClear, askToHide, showMeasures } = surroundings;
  const forEach = (step: (object: Id) => void) => (): void => {
    for (const { id } of selected.value) step(id);
  };
  return {
    assign: surroundings.askWhoTakesCare,
    bend: showMeasures,
    measures: showMeasures,
    grid: surroundings.showGrid,
    copy_link: forEach(surroundings.copyLink),
    info: forEach(surroundings.showInfo),
    report: forEach(surroundings.report),
    hide_from_others: forEach(askToHide),
    show_to_others: forEach(askToHide),
    clear_contents: () => {
      askToClear(selected.value.map(({ id }) => id));
    },
  };
}

function clipboardSteps(
  { selected, remove }: ActionSurroundings,
  clipboard: ObjectClipboard,
): Steps<ClipboardAction> {
  return {
    copy: () => void clipboard.write(),
    cut: () => {
      const selection = (): string => selected.value.map(({ id }) => id).join();
      const written = selection();
      void clipboard.write().then((isWritten) => {
        // Whatever has been selected meanwhile was not meant.
        if (!isWritten || selection() !== written) return;
        clipboard.keepInCharge();
        remove();
      });
    },
    paste: () => void clipboard.read(),
    duplicate: () => void clipboard.duplicate(selected.value, clipboard.repeatedOffset()),
  };
}

function changingSteps(
  { desk, own, selected, isHidden }: ActionSurroundings,
  free: ComputedRef<readonly BoardObject[]>,
  copiedStyle: ShallowRef<Style | null>,
): Steps<ChangingAction> {
  const performing = (operations: () => readonly Operation[]) => (): void => {
    desk()?.perform(operations());
  };
  const assigning = (change: (objects: readonly Assignable[]) => Operation[]): (() => void) =>
    performing(() => change(assignableOf({ free: free.value, isHidden })));
  const protecting = (isProtected: boolean): (() => void) =>
    performing(() =>
      selected.value.map(({ id }) => ({
        op: 'set',
        object: id,
        props: { protected: isProtected },
      })),
    );
  return {
    assign_me: assigning((objects) => (own.value === null ? [] : assignTo(own.value, objects))),
    release_me: assigning((objects) => (own.value === null ? [] : release(own.value, objects))),
    unassign: assigning((objects) => release(null, objects)),
    protect: protecting(true),
    unprotect: protecting(false),
    convert_note: performing(() => convertOperations(free.value, 'convert_note')),
    convert_shape: performing(() => convertOperations(free.value, 'convert_shape')),
    free_sizes: performing(() => freeSizes(free.value)),
    copy_style: () => {
      const [first] = selected.value;
      copiedStyle.value = first === undefined ? null : styleOf(first);
    },
    paste_style: () => {
      const style = copiedStyle.value;
      if (style !== null) desk()?.perform(styleOperations(free.value, style));
    },
    select_similar: () => {
      selectSimilar(desk(), selected.value);
    },
    stack: () => {
      stack(desk(), free.value);
    },
  };
}

function selectSimilar(desk: ActionDesk | null, objects: readonly BoardObject[]): void {
  const view = desk?.session?.view;
  if (view === undefined) return;
  const all = Array.from(view.ids()).flatMap((id) => view.get(id) ?? []);
  desk?.engine.select(similarTo(objects, all));
}

function stack(desk: ActionDesk | null, objects: readonly BoardObject[]): void {
  const view = desk?.session?.view;
  const stacked = view === undefined ? null : stackUp(objects, view, crypto.randomUUID());
  if (stacked !== null) desk?.perform(stacked.operations, [stacked.stack]);
}

/** What the browser itself offers: its menu, its shortcuts. */
function listenToClipboard(
  clipboard: ObjectClipboard,
  { mayCut, remove }: { mayCut: () => boolean; remove: () => void },
): void {
  const early = { capture: true } as const;
  const onCopy = (event: ClipboardEvent): void => {
    const isCut = event.type === 'cut';
    if (isCut && !mayCut()) return;
    if (!clipboard.copy(event) || !isCut) return;
    clipboard.keepInCharge();
    remove();
  };
  const onPaste = (event: ClipboardEvent): void => {
    clipboard.paste(event);
  };
  document.addEventListener('copy', onCopy, early);
  document.addEventListener('cut', onCopy, early);
  document.addEventListener('paste', onPaste, early);
  onScopeDispose(() => {
    document.removeEventListener('copy', onCopy, early);
    document.removeEventListener('cut', onCopy, early);
    document.removeEventListener('paste', onPaste, early);
  });
}
