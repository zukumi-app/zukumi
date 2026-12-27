import type { EngineState } from '@zukumi/engine';
import {
  acceptsField,
  captionProperty,
  captionsOf,
  isAllowedChange,
  isBlank,
  newObject,
  objectSize,
  type BoardObject,
  type CreateOperation,
  type Id,
  type Operation,
} from '@zukumi/model';
import { computed, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import type { Desk } from '../board/desk';
import type { EarlyKeys } from '../keyboard/early-keys';
import { isFree } from '../keyboard/free-focus';
import type { Templates } from '../toolbar/templates';
import { untilLoaded, type AskAgain } from '../loading/retry';
import { draftOf, type BegunStorage, type BegunText } from './begun-texts';
import { EarlyWriting, type EarlyText, type WriteIntent } from './early-writing';
import { plainContent } from './start-text';
import type { TextCommand } from './text-commands';
import type { BarWish, TextFormat } from './text-field';
import type { CheckedItem, WritingDesk, WritingHost } from './writing-desk';

export interface WritingSurroundings {
  /** Lies exactly over the canvas. */
  readonly parent: Readonly<Ref<HTMLElement | null>>;
  readonly begun: BegunStorage;
  /** Pressed while the board was loading. */
  readonly earlyKeys: EarlyKeys;
  readonly engineState: Readonly<ShallowRef<EngineState | null>>;
  readonly mayEdit: ComputedRef<boolean>;
  /** Whether the next character goes on with the chosen object. During a vote and in a menu, keys mean something else. */
  readonly continuesChosen: Readonly<Ref<boolean>>;
  templates(): Templates;
  nameOf(object: BoardObject): string;
  /** Nobody can write in such an object, or this person cannot. */
  isFixed(object: BoardObject): boolean;
  /** Without a text the object stays empty, because others could read along during a round. */
  staysEmpty(object: BoardObject): boolean;
  /** Writing goes on in a new note next to such an object. */
  divertedFromEmpty(): void;
  /** An empty board has a note ready, and the person hears about it. */
  invited(): void;
  interrupted(): void;
  /** Items of a check list are done or open now. */
  checked(isDone: boolean): void;
  /** The person wants to go on in the bar for text. */
  asked(wish: BarWish): void;
  /** Writing has led on to something new, which screen readers want to hear about. */
  added(operations: readonly Operation[]): void;
  /** The field could not be loaded. What has been typed stays until it is. */
  readonly askAgain: AskAgain;
}

/** Connects the writing field with the canvas: when it opens, waits and closes. */
export function useWriting(surroundings: WritingSurroundings): {
  /** The object the person is writing in. */
  object: Readonly<ShallowRef<Id | null>>;
  /** What the bar for text shows, `null` while nobody writes. */
  format: Readonly<ShallowRef<TextFormat | null>>;
  run: (command: TextCommand) => void;
  /** Someone has pressed a box on the board. */
  check: (item: CheckedItem) => void;
  prepare: (desk: Desk) => Promise<void>;
  write: (intent: WriteIntent) => void;
  /** Writes in an object from elsewhere on the page. */
  writeAt: (object: BoardObject, field: string, host: WritingHost) => void;
  end: () => void;
  /** Forgets a wish to write that came before the field was loaded. Says whether there was one. */
  takeBack: () => boolean;
  /** The next character belongs to the chosen object again, for example after its colour changed. */
  resume: () => void;
  /** Whether the next character continues the text of the chosen object. */
  isReady: () => boolean;
  /** Writes a character that the board has kept back until it was clear what it means. */
  insert: (text: string) => void;
  /** Back into the open field after something else had the focus, or its place has changed. */
  refocus: () => void;
  changed: (ids: ReadonlySet<Id>) => void;
  revertText: (phase: Id, direction: 'undo' | 'redo') => void;
  /** Goes on in a new note. Says whether the last one stays with its text. */
  moveOn: (own: Id) => boolean;
  next: () => void;
  leave: () => void;
  /** Saves at once what has been typed a moment ago. */
  save: () => void;
  close: () => void;
} {
  const { engineState, mayEdit, continuesChosen } = surroundings;
  const object = shallowRef<Id | null>(null);
  const format = shallowRef<TextFormat | null>(null);
  /** Id of the note that lies ready on an empty board. */
  const invitation = shallowRef<Id | null>(null);
  let desk: Desk | null = null;
  let writing: WritingDesk | null = null;
  /** Until the full field has loaded. */
  let early: EarlyWriting | null = null;
  /** Left by a reload, until the full field puts it on the board. */
  let begun: readonly BegunText[] = [];
  /** Asked for before there was a place to write in. */
  let wish: WriteIntent | null = null;
  // Focusing a field on a touch screen brings up the keyboard, so there it takes a second tap.
  const hasFinePointer = matchMedia('(pointer: fine)').matches;

  async function prepare(opened: Desk): Promise<void> {
    desk = opened;
    const { session, engine } = opened;
    const parent = surroundings.parent.value;
    const { earlyKeys } = surroundings;
    if (session === null || parent === null) {
      earlyKeys.close();
      return;
    }
    const isElsewhere = !isFree(document.activeElement);
    early = new EarlyWriting({
      engine,
      parent,
      labelFor: (target) => surroundings.nameOf(target),
      changed: (target) => {
        object.value = target?.id ?? null;
      },
      composed: handOver,
    });
    begun = surroundings.begun.read();
    if (wish !== null) begin(wish);
    else if (mayEdit.value && session.isUntouched && begun.length === 0) invite();
    wish = null;
    if (isElsewhere) earlyKeys.close();
    else void earlyKeys.replay();

    const [{ WritingDesk }, { openTextField }] = await loadField();
    writing = new WritingDesk({
      engine,
      session,
      parent,
      openField: openTextField,
      labelFor: (target) => surroundings.nameOf(target),
      isFixed: (target) => surroundings.isFixed(target),
      staysEmpty: (target) => surroundings.staysEmpty(target),
      changed: (target) => {
        object.value = target;
      },
      formatted: (next) => {
        format.value = next;
      },
      checked: (isDone) => {
        surroundings.checked(isDone);
      },
      asked: (wish) => {
        surroundings.asked(wish);
      },
      interrupted: () => {
        surroundings.interrupted();
      },
      added: (operations) => {
        surroundings.added(operations);
      },
    });
    goOnWithBegun();
    handOver();
  }

  /** Loaded after the first picture. The canvas is of use without it, and a plain field takes its place. */
  const loadField = untilLoaded(
    () => Promise.all([import('./writing-desk'), import('./text-field')]),
    surroundings.askAgain,
  );

  function goOnWithBegun(): void {
    const full = writing;
    const session = desk?.session ?? null;
    if (full === null || session === null) return;
    for (const { object: id, field, text: typed, draft } of begun) {
      const known = session.view.get(id);
      const target = known === undefined ? newDraft(id, draft) : withPlaceFor(field, known, draft);
      if (target === null) {
        session.keepText({ object: id, field, content: plainContent(typed) }, 'deleted');
        continue;
      }
      const isDraft = target !== known;
      take({
        intent: { type: 'write', object: target, field, draft: isDraft, caret: 'end' },
        isInvitation: false,
        host: null,
        typed: { text: typed, anchor: typed.length, head: typed.length, held: [] },
        isLeft: true,
      });
      full.end();
    }
    begun = [];
    surroundings.begun.write([]);
  }

  /** Goes on in the full field. Says whether the text has gone to a new note beside the object. */
  function take(
    { intent, isInvitation, host, typed, isLeft }: EarlyText,
    keepsFocus = true,
  ): boolean {
    const target = desk?.session?.view.get(intent.object.id) ?? intent.object;
    const goesBeside = host === null && staysEmpty({ ...intent, object: target });
    if (goesBeside) divert(target);
    else
      writing?.begin({
        object: intent.object,
        field: intent.field,
        isDraft: intent.draft,
        caret: intent.caret,
        isWaiting: false,
        isInvitation: isInvitation && intent.object.id === invitation.value,
        keepsFocus,
        ...(host !== null && !isLeft && { host }),
      });
    writing?.adopt(typed);
    return goesBeside;
  }

  /** The full field takes over as soon as it is there and nobody is in the middle of a character. */
  function handOver(): void {
    if (writing === null || early === null) return;
    // A new object is chosen, which would get in the way of whoever is drawing the next one.
    if (engineState.value !== null && engineState.value.gesture !== 'none') {
      watch(() => engineState.value?.gesture, handOver, { once: true });
      return;
    }
    const full = writing;
    const keys = early.takeKeys();
    const { activeElement } = document;
    const isElsewhere = !isFree(activeElement);
    const chosen = engineState.value?.selection ?? [];
    const { isOpen, hasFocus } = early;
    const left: WriteIntent[] = [];
    const isDone = early.handOver((text) => {
      const goesBeside = take(text, text.isLeft || !hasFocus);
      if (!text.isLeft) return;
      full.end();
      // A new note is chosen by itself.
      left.push({ ...text.intent, draft: text.intent.draft || goesBeside });
    });
    if (!isDone) return;
    early = null;
    surroundings.begun.write([]);
    const last = left.at(-1);
    if (last !== undefined && !isOpen)
      goOnAfter(last, chosen, isElsewhere ? activeElement : null, keys);
    if (mayEdit.value) waitIn(full.object === null && !isElsewhere ? candidate.value : null);
    else full.interrupt();
  }

  /** As if the text had been on the board at the moment the person finished it. */
  function goOnAfter(
    { object: target, draft }: WriteIntent,
    chosen: readonly Id[],
    elsewhere: Element | null,
    keys: readonly KeyboardEvent[],
  ): void {
    if (chosen.length > 0) desk?.engine.select(chosen);
    else if (!draft) desk?.engine.select([target.id]);
    if (elsewhere === null) desk?.engine.focus();
    else if (elsewhere instanceof HTMLElement) elsewhere.focus({ preventScroll: true });
    if (keys.length === 0) return;
    // The page learns about the selection with the next picture.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        for (const key of keys) {
          document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', key));
        }
      });
    });
  }

  function takesInvitation(): boolean {
    return engineState.value?.tool === 'select' && isFree(document.activeElement);
  }

  /** Lays a note on an empty board, so that the first character already has a place. */
  function invite(): void {
    if (desk === null) return;
    const { kind, props } = surroundings.templates().note;
    const id = crypto.randomUUID();
    const note = newObject(
      { op: 'create', object: id, kind, props: { ...props, x: 0, y: 0, order: 'V00000' } },
      null,
      0,
    );
    if (note === null) return;
    const { width, height } = objectSize(note);
    const place = desk.engine.freePlace({ width, height: height === 'content' ? width : height });
    invitation.value = id;
    const placed = { ...note, props: { ...note.props, ...place } } as BoardObject;
    // Whoever has already begun with something else keeps the focus.
    if (takesInvitation()) {
      begin({ type: 'write', object: placed, field: 'text', draft: true, caret: 'end' });
      surroundings.invited();
      return;
    }
    const { text } = surroundings.earlyKeys;
    if (text.trim() === '') {
      desk.engine.setDraft(placed);
      return;
    }
    // The text was meant for the note, although the person has gone on since.
    begun = [{ object: id, field: 'text', text, draft: draftOf(placed) }];
    surroundings.earlyKeys.close();
  }

  function begin(intent: WriteIntent, isWaiting = false, host?: WritingHost): void {
    const { object: target, field, draft, caret } = intent;
    if (surroundings.isFixed(target)) return;
    const goesBeside = staysEmpty(intent);
    if (early !== null) {
      if (isWaiting) return;
      if (goesBeside && host !== undefined) divert(target, host);
      else early.begin(intent, target.id === invitation.value, host);
      return;
    }
    if (goesBeside) {
      if (!isWaiting) divert(target, host);
      return;
    }
    writing?.begin({
      object: target,
      field,
      isDraft: draft,
      caret,
      isWaiting,
      isInvitation: target.id === invitation.value,
      ...(host !== undefined && { host }),
    });
  }

  function staysEmpty({ object: target, draft }: WriteIntent): boolean {
    return !draft && target.kind === 'note' && hasNoText(target) && surroundings.staysEmpty(target);
  }

  function divert(note: BoardObject, host?: WritingHost): void {
    if (note.kind !== 'note') return;
    if (host === undefined) writing?.beginBeside(note);
    else host.next();
    surroundings.divertedFromEmpty();
  }

  function changed(ids: ReadonlySet<Id>): void {
    writing?.boardChanged(ids);
    const size = desk?.session?.view.size ?? 0;
    if (invitation.value === null || size === 0) return;
    // The first object is there, whoever has made it. The invitation does not come back.
    const note = invitation.value;
    invitation.value = null;
    if (desk?.session?.view.get(note) !== undefined) return;
    if (early !== null && object.value !== null) {
      // Whoever has begun to write in it goes on, in what becomes a note of their own.
      if (object.value !== note || early.isWritten) return;
      early.leave();
    }
    if (writing?.object === note) writing.end();
    // Whoever writes in something else goes on, and what they write in stays where it is.
    if (writing === null || writing.object === null) desk?.engine.setDraft(null);
  }

  /** The text of an object that goes on with the next character, `null` if that is not clear. */
  function nextFieldIn(target: BoardObject): string | null {
    if (target.kind !== 'connector') return 'text';
    const chosen = engineState.value?.chosenCaption ?? null;
    if (chosen !== null) return chosen;
    return captionsOf(target).length === 0 ? 'text' : null;
  }

  /** The one object whose text goes on with the next character. */
  const candidate = computed(() => {
    const state = engineState.value;
    if (!hasFinePointer || !mayEdit.value || !continuesChosen.value || state === null) return null;
    const isCalm = state.tool === 'select' && state.gesture === 'none';
    const isChosen = state.selection.length === 1 && state.selectedBy === 'pointer';
    return isCalm && isChosen ? (state.selection[0] ?? null) : null;
  });

  function waitIn(id: Id | null): void {
    const target = id === null ? undefined : desk?.session?.view.get(id);
    const field = target === undefined ? null : nextFieldIn(target);
    if (target !== undefined && field !== null)
      begin({ type: 'write', object: target, field, draft: false, caret: 'end' }, true);
  }

  // Whoever has gone on to something else no longer wants to write in the object before.
  watch(
    () => engineState.value?.selection,
    (selection) => {
      if (wish !== null && selection?.includes(wish.object.id) !== true) {
        if (wish.draft) desk?.engine.setDraft(null);
        wish = null;
      }
      const isElsewhere = selection !== undefined && selection.length > 0;
      if (isElsewhere && object.value !== null && !selection.includes(object.value)) early?.leave();
    },
  );

  watch([candidate, () => engineState.value?.chosenCaption ?? null], ([id], [before]) => {
    if (writing === null || writing.isWriting) return;
    if (before !== null && writing.object === before) writing.end();
    waitIn(id);
  });

  watch(mayEdit, (isAllowed) => {
    if (!isAllowed) writing?.interrupt();
  });

  return {
    object,
    format,
    run: (command) => writing?.run(command),
    check: (item) => writing?.check(item),
    prepare,
    write: (intent) => {
      if (desk === null) wish = intent;
      else begin(intent);
    },
    writeAt: (target, field, host) => {
      begin({ type: 'write', object: target, field, draft: false, caret: 'end' }, false, host);
    },
    end: () => {
      wish = null;
      early?.leave();
      writing?.end();
    },
    takeBack: () => {
      const hadWish = wish !== null;
      if (wish?.draft === true) desk?.engine.setDraft(null);
      wish = null;
      if (early !== null) return early.takeBack() || hadWish;
      writing?.end();
      return hadWish;
    },
    isReady: () => writing !== null && writing.object !== null && !writing.isWriting,
    insert: (text) => writing?.insert(text),
    refocus: () => (early ?? writing)?.refocus(),
    resume: () => {
      if (writing === null || writing.isWriting) return;
      if (writing.object === null) waitIn(candidate.value);
      else writing.resume();
    },
    changed,
    revertText: (phase, direction) => writing?.revertPhase(phase, direction),
    moveOn: (own) => writing?.moveOn(own) ?? false,
    next: () => writing?.press('next_right'),
    leave: () => {
      early?.leave();
      writing?.press('leave');
    },
    save: () => {
      writing?.save();
      const texts = [...begun, ...(early?.begun ?? [])];
      if (early !== null) surroundings.begun.write(texts);
    },
    close: () => writing?.stop(),
  };
}

/** Checks kind and properties itself. */
function newDraft(id: Id, draft: BegunText['draft']): BoardObject | null {
  if (draft === null) return null;
  return newObject({ op: 'create', object: id, ...draft } as CreateOperation, null, 0);
}

/** The place of a text on a connector may not have been saved before the reload. */
function withPlaceFor(
  field: string,
  object: BoardObject,
  draft: BegunText['draft'],
): BoardObject | null {
  if (acceptsField(object, field)) return object;
  const property = captionProperty(field);
  const props = property === null ? {} : { [property]: draft?.props[property] };
  if (object.kind !== 'connector' || !isAllowedChange(object, props)) return null;
  const placed = { ...object, props: { ...object.props, ...props } };
  return acceptsField(placed, field) ? placed : null;
}

function hasNoText({ texts: { text } }: BoardObject): boolean {
  return text === undefined || isBlank(text.content);
}
