import type { EngineState } from '@zukumi/engine';
import {
  isVeiled,
  outerRect,
  standaloneCopies,
  styleOf,
  withContent,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
  type Point,
  type Style,
  isAssignable,
  type Assignable,
} from '@zukumi/model';
import {
  computed,
  onScopeDispose,
  shallowRef,
  type ComputedRef,
  type Ref,
  type ShallowRef,
} from 'vue';
import { offeredArranging } from '../arrange/offered';
import type { Desk } from '../board/desk';
import { canBeCleared } from '../clearing/offered';
import { clipHtml, clipText, readClip, type Clip } from '../clipboard/board-clip';
import { besideOthers, nextOffset, type LastCopy } from '../clipboard/repeat-offset';
import { highestOrder } from '../connection/adoption';
import { canReverse, offeredForConnectors } from '../connectors/offered';
import { takesClipboard } from '../keyboard/areas';
import { stackUp } from '../kinds/stack/stack-operations';
import { assignTo, isInCharge } from '../people/assigning';
import { convertOperations, offeredConversions } from './convert';
import { canUnlock, isFixed } from './fixed';
import { freeSizes, offeredSizes } from './font-sizes';
import { canBend } from './measures';
import { unionOf } from './move';
import { arrangeCommands, connectorCommands, type ObjectAction } from './object-action';
import { styleOperations } from './shared-style';
import { similarTo } from './similar';
import type { HidingAction } from '../withheld/offered-hiding';

export interface ActionSurroundings {
  desk(): Desk | null;
  readonly host: Readonly<Ref<HTMLElement | null>>;
  readonly engineState: Readonly<ShallowRef<EngineState | null>>;
  readonly selected: ComputedRef<BoardObject[]>;
  readonly mayEdit: ComputedRef<boolean>;
  /** Only with full access. */
  readonly mayProtect: ComputedRef<boolean>;
  /** The person wants to see the selection as a grid first. */
  showGrid(): void;
  /** The person wants to enter size, place and angle as numbers. */
  showMeasures(): void;
  readonly board: Id;
  /** Gives the objects pictures of this board. */
  bringPictures(clip: Clip): Promise<readonly BoardObject[]>;
  /** Where the middle of what is pasted comes to lie. */
  placeToPaste(): Point | undefined;
  /** Text from another program came out of the clipboard. */
  pasteText(text: string, at: Point): void;
  /** Says whether the board takes them. */
  pasteFiles(files: readonly Blob[], at: Point): boolean;
  copyLink(object: Id): void;
  /** Only the person sees the object. */
  isHidden(object: Id): boolean;
  /** Whether only the person will see a new note. */
  hidesNotes(): boolean;
  /** The person finds the object unacceptable. */
  report(object: Id): void;
  /** Whether the board keeps who has created and changed an object, and the person may know. */
  readonly keepsInfo: ComputedRef<boolean>;
  /** The person wants to know who has created and changed the object. */
  showInfo(object: Id): void;
  /** Not during a round, because nothing can be secured beforehand while notes are hidden. */
  readonly mayClear: ComputedRef<boolean>;
  /** The person wants to empty the selected objects for the next group. */
  askToClear(objects: readonly Id[]): void;
  /** Whether others stop or start to see something. */
  readonly hiding: ComputedRef<HidingAction | null>;
  /** The person wants to hide something from others or show it again. */
  askToHide(object: Id): void;
  /** Who can take care of something themselves. Null while nobody may be named. */
  readonly own: ComputedRef<Id | null>;
  /** Whether this board wants people in charge. Those who are can always be taken off. */
  readonly isAssigning: ComputedRef<boolean>;
  /** The person wants to say who takes care of the selected objects. */
  askWhoTakesCare(): void;
  /** Deletes what is selected, or asks first. */
  remove(): void;
  /** The browser does not let the page read or write the clipboard. */
  clipboardRefused(): void;
}

export interface ObjectActions {
  offered: ComputedRef<ReadonlySet<ObjectAction>>;
  /** Offered as well, but without an effect on this selection. */
  idle: ComputedRef<ReadonlySet<ObjectAction>>;
  act: (action: ObjectAction) => void;
  duplicate: (objects: readonly BoardObject[], by: Point) => Promise<void>;
}

/** What a person can do with the selected objects apart from moving and colouring them. */
export function useObjectActions(surroundings: ActionSurroundings): ObjectActions {
  const { board, desk, host, selected, mayEdit, mayProtect } = surroundings;
  const copiedStyle = shallowRef<Style | null>(null);
  let lastCopy: LastCopy | null = null;

  const free = computed(() =>
    selected.value.filter((object) => !isFixed(object, mayProtect.value)),
  );

  const isUnlockable = (object: BoardObject) => canUnlock(object, mayProtect.value);
  const isProtected = computed(() => selected.value.every(({ props }) => props.protected));

  const offered = computed<ReadonlySet<ObjectAction>>(() => {
    const hasSome = selected.value.length > 0;
    const isFree = mayEdit.value && free.value.length > 0;
    // Others would hear of a hidden note by a link, a report, or an object that takes its place.
    const isOpen = !selected.value.some(({ id }) => surroundings.isHidden(id));
    return new Set<ObjectAction>([
      ...(hasSome ? (['copy', 'select_similar'] as const) : []),
      ...(selected.value.length === 1 && isOpen ? (['copy_link', 'report'] as const) : []),
      ...(selected.value.length === 1 && isOpen && surroundings.keepsInfo.value
        ? (['info'] as const)
        : []),
      ...(mayEdit.value ? (['paste'] as const) : []),
      ...(hasSome && mayEdit.value ? (['copy_style', 'duplicate'] as const) : []),
      ...(mayEdit.value && !isFree && selected.value.some(isUnlockable)
        ? (['unlock'] as const)
        : []),
      ...(hasSome && mayProtect.value && !selected.value.some(isVeiled)
        ? ([isProtected.value ? 'unprotect' : 'protect'] as const)
        : []),
      ...(surroundings.hiding.value === null ? [] : [surroundings.hiding.value]),
      ...(mayEdit.value && surroundings.mayClear.value && selected.value.some(canBeCleared)
        ? (['clear_contents'] as const)
        : []),
      ...(isFree ? offeredAssigning() : []),
      ...(isFree ? (['cut'] as const) : []),
      ...(isFree && copiedStyle.value !== null ? (['paste_style'] as const) : []),
      ...(isFree ? offeredArranging(free.value) : []).filter((each) => isOpen || each !== 'stack'),
      ...(isFree && isOpen ? offeredConversions(free.value) : []),
      ...(isFree ? offeredSizes(free.value) : []),
      ...(isFree ? offeredForConnectors(free.value) : []),
      ...(isFree && hasMeasures(selected.value) ? (['measures'] as const) : []),
      ...(isFree && selected.value.length === 1 && selected.value.every(canBend)
        ? (['bend'] as const)
        : []),
    ]);
  });

  /** Notes and cards others see as well. What only this person sees keeps nobody in charge. */
  function assignable(): Assignable[] {
    return free.value
      .filter((object): object is Assignable & BoardObject => isAssignable(object))
      .filter(({ id }) => !surroundings.isHidden(id));
  }

  function offeredAssigning(): ObjectAction[] {
    const [own, objects] = [surroundings.own.value, assignable()];
    if (own === null || objects.length === 0) return [];
    if (!surroundings.isAssigning.value) return isInCharge(null, objects) ? [] : ['unassign'];
    return ['assign', isInCharge(own, objects) ? 'release_me' : 'assign_me'];
  }

  const idle = computed<ReadonlySet<ObjectAction>>(
    () => new Set<ObjectAction>(canReverse(free.value) ? [] : ['reverse']),
  );

  function act(wanted: ObjectAction): void {
    // One command does both.
    const opposite: Partial<Record<ObjectAction, ObjectAction>> = {
      assign_me: 'release_me',
      hide_from_others: 'show_to_others',
      lock: 'unlock',
      protect: 'unprotect',
    };
    const back = opposite[wanted] ?? null;
    const action = back !== null && offered.value.has(back) ? back : wanted;
    if (!offered.value.has(action)) return;
    switch (action) {
      case 'copy':
        void writeClip();
        break;
      case 'copy_link':
        for (const { id } of selected.value) surroundings.copyLink(id);
        break;
      case 'info':
        for (const { id } of selected.value) surroundings.showInfo(id);
        break;
      case 'report':
        for (const { id } of selected.value) surroundings.report(id);
        break;
      case 'hide_from_others':
      case 'show_to_others':
        for (const { id } of selected.value) surroundings.askToHide(id);
        break;
      case 'clear_contents':
        surroundings.askToClear(selected.value.map(({ id }) => id));
        break;
      case 'assign':
        surroundings.askWhoTakesCare();
        break;
      case 'assign_me':
        perform(assignTo(surroundings.own.value, assignable()));
        break;
      case 'release_me':
      case 'unassign':
        perform(assignTo(null, assignable()));
        break;
      case 'cut':
        void writeClip().then((isWritten) => {
          if (isWritten) surroundings.remove();
        });
        break;
      case 'paste':
        void readClipboard();
        break;
      case 'duplicate':
        void duplicate(selected.value, repeatedOffset());
        break;
      case 'copy_style':
        copiedStyle.value = selected.value[0] === undefined ? null : styleOf(selected.value[0]);
        break;
      case 'paste_style':
        if (copiedStyle.value !== null) perform(styleOperations(free.value, copiedStyle.value));
        break;
      case 'select_similar':
        selectSimilar();
        break;
      case 'grid':
        surroundings.showGrid();
        break;
      case 'stack':
        stack();
        break;
      case 'measures':
      case 'bend':
        surroundings.showMeasures();
        break;
      case 'even_sizes':
        desk()?.engine.run({ type: 'even_font_sizes' });
        break;
      case 'free_sizes':
        perform(freeSizes(free.value));
        break;
      case 'protect':
      case 'unprotect':
        perform(
          selected.value.map(({ id }) => ({
            op: 'set',
            object: id,
            props: { protected: action === 'protect' },
          })),
        );
        break;
      case 'convert_note':
      case 'convert_shape':
        perform(convertOperations(free.value, action));
        break;
      case 'reverse':
      case 'loosen_ends':
      case 'insert_step':
      case 'add_caption':
        desk()?.engine.run(connectorCommands[action]);
        break;
      case 'choose_caption':
      case 'choose_start':
      case 'choose_end':
        desk()?.engine.run(connectorCommands[action]);
        // The arrow keys belong to the board.
        desk()?.engine.focus();
        break;
      default:
        desk()?.engine.run(arrangeCommands[action]);
    }
  }

  function perform(operations: readonly Operation[]): void {
    desk()?.perform(operations);
  }

  function selectSimilar(): void {
    const board = desk();
    const view = board?.session?.view;
    if (board === null || view === undefined) return;
    board.engine.select(similarTo(selected.value, objectsIn(view)));
  }

  async function duplicate(objects: readonly BoardObject[], by: Point): Promise<void> {
    const view = desk()?.session?.view;
    if (view !== undefined) await insert(withHeld(objects, view), () => by);
  }

  function repeatedOffset(): Point {
    const ids = selected.value.map(({ id }) => id);
    return nextOffset(lastCopy, ids, (id) => desk()?.engine.bounds(id) ?? null);
  }

  /** Loaded only when it is needed, because it brings the text format along. */
  async function insert(
    objects: readonly BoardObject[],
    offset: (view: DocumentView) => Point,
  ): Promise<void> {
    const { copiesOf } = await import('../clipboard/copies');
    const board = desk();
    const view = board?.session?.view;
    if (board === null || view === undefined || !mayEdit.value) return;
    const { operations, texts, select, pair } = copiesOf(objects, {
      view,
      by: offset(view),
      above: highestOrder(view),
      newId: () => crypto.randomUUID(),
    });
    board.perform(operations, select, texts);
    lastCopy = pair;
  }

  // Clipboard

  /** In reading order, with everything the selected frames hold. */
  function clipped(): BoardObject[] {
    const view = desk()?.session?.view;
    if (view === undefined) return [];
    const get = (id: Id) => view.get(id);
    const boundsOf = (id: Id) => desk()?.engine.bounds(id) ?? null;
    const objects = withHeld(selected.value, view).toSorted((a, b) => {
      const [first, second] = [boundsOf(a.id), boundsOf(b.id)];
      if (first === null || second === null) return 0;
      return first.y - second.y || first.x - second.x;
    });
    return standaloneCopies(objects, get, (id) => boundsOf(id)?.height);
  }

  async function writeClip(): Promise<boolean> {
    const objects = clipped();
    const parts = { 'text/plain': clipText(objects), 'text/html': clipHtml({ board, objects }) };
    const blobs = Object.entries(parts).map(
      ([type, content]) => [type, new Blob([content], { type })] as const,
    );
    try {
      await navigator.clipboard.write([new ClipboardItem(Object.fromEntries(blobs))]);
      return true;
    } catch {
      surroundings.clipboardRefused();
      return false;
    }
  }

  async function readClipboard(): Promise<void> {
    try {
      for (const item of await navigator.clipboard.read()) {
        const read = async (type: string) =>
          item.types.includes(type) ? (await item.getType(type)).text() : '';
        const clip = readClip(await read('text/html'));
        const picture = item.types.find((type) => type.startsWith('image/'));
        const text = await read('text/plain');
        if (clip !== null) await pasteClip(clip);
        else if (picture !== undefined && text === '') pasteFiles([await item.getType(picture)]);
        else pasteText(text);
      }
    } catch {
      surroundings.clipboardRefused();
    }
  }

  async function pasteClip(clip: Clip): Promise<void> {
    // Taken before the wait, because the pointer may move on meanwhile.
    const at = surroundings.placeToPaste();
    const isOwn = clip.board === board;
    await paste(isOwn ? clip.objects : await surroundings.bringPictures(clip), at);
  }

  /** The middle comes to lie under the pointer, or in the middle of the view. */
  async function paste(objects: readonly BoardObject[], at: Point | undefined): Promise<void> {
    const byId = new Map(objects.map((object) => [object.id, object]));
    const area = unionOf(objects.map((object) => outerRect(object, (id) => byId.get(id))));
    const isOpen = ({ kind }: BoardObject): boolean =>
      kind !== 'note' || !surroundings.hidesNotes();
    const open = objects.find(isOpen);
    const first = open ?? objects[0];
    if (first === undefined || area === null || at === undefined) return;
    const by = { x: at.x - area.x - area.width / 2, y: at.y - area.y - area.height / 2 };
    const copy = outerRect(first, (id) => byId.get(id));
    // The place of something open must not tell others that a hidden note lies there.
    await insert(objects, (view) =>
      besideOthers(
        copy,
        by,
        [...view.ids()]
          .filter((id) => open === undefined || !surroundings.isHidden(id))
          .flatMap((id) => desk()?.engine.bounds(id) ?? []),
      ),
    );
  }

  function stack(): void {
    const view = desk()?.session?.view;
    const stacked = view === undefined ? null : stackUp(free.value, view, crypto.randomUUID());
    if (stacked !== null) desk()?.perform(stacked.operations, [stacked.stack]);
  }

  function pasteText(text: string): void {
    const at = surroundings.placeToPaste();
    if (at !== undefined && text.trim() !== '') surroundings.pasteText(text, at);
  }

  function pasteFiles(files: readonly Blob[]): boolean {
    const at = surroundings.placeToPaste();
    return at !== undefined && files.length > 0 && surroundings.pasteFiles(files, at);
  }

  /** The event itself names where text was selected last, which may be somewhere else. */
  function isForBoard({ type }: ClipboardEvent): boolean {
    return host.value !== null && takesClipboard(type, host.value);
  }

  function onCopy(event: ClipboardEvent): void {
    if (!isForBoard(event) || event.clipboardData === null || selected.value.length === 0) return;
    const isCut = event.type === 'cut';
    if (isCut && !offered.value.has('cut')) return;
    const objects = clipped();
    event.clipboardData.setData('text/plain', clipText(objects));
    event.clipboardData.setData('text/html', clipHtml({ board, objects }));
    event.preventDefault();
    if (isCut) surroundings.remove();
  }

  function onPaste(event: ClipboardEvent): void {
    const { clipboardData } = event;
    if (!isForBoard(event) || !mayEdit.value || clipboardData === null) return;
    const html = clipboardData.getData('text/html');
    const text = clipboardData.getData('text/plain');
    const clip = readClip(html);
    // Office programs add a picture of the text. Files bring their name along, but no markup.
    if (clip === null && (text === '' || html === '') && pasteFiles([...clipboardData.files])) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // Text goes on where the person is about to write.
    const waiting = document.activeElement?.closest('[data-waiting]') ?? null;
    if (clip === null && waiting !== null) return;
    event.preventDefault();
    // Otherwise the field that waits for text would take the objects.
    event.stopPropagation();
    if (clip === null) pasteText(text);
    else void pasteClip(clip);
  }

  const early = { capture: true } as const;
  document.addEventListener('copy', onCopy, early);
  document.addEventListener('cut', onCopy, early);
  document.addEventListener('paste', onPaste, early);
  onScopeDispose(() => {
    document.removeEventListener('copy', onCopy, early);
    document.removeEventListener('cut', onCopy, early);
    document.removeEventListener('paste', onPaste, early);
  });

  return { offered, idle, act, duplicate };
}

/** The way of a connector follows from its ends. */
function hasMeasures([only, second]: readonly BoardObject[]): boolean {
  return only !== undefined && second === undefined && only.kind !== 'connector';
}

function withHeld(objects: readonly BoardObject[], view: DocumentView): BoardObject[] {
  const ids = withContent(
    objects.map(({ id }) => id),
    view,
  );
  return [...ids].flatMap((id) => view.get(id) ?? []);
}

function* objectsIn(view: DocumentView): Generator<BoardObject> {
  for (const id of view.ids()) {
    const object = view.get(id);
    if (object !== undefined) yield object;
  }
}
