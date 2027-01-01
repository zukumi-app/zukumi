import { acceptsField, textOf, type Id } from '@zukumi/model';
import { watch } from 'vue';
import { isFree, isNowhere } from '../keyboard/free-focus';
import { targetOf } from './begun-drafts';
import { charactersOf, restored, type BegunText } from './begun-texts';
import type { EarlyText, EarlyWriting, WriteIntent } from './early-writing';
import { plainContent } from './start-text';
import { objectOnBoard, type WritingContext } from './writing-context';
import type { WritingDesk } from './writing-desk';
import { hasWritten } from './writing-document';
import type { WritingStarts } from './writing-starts';
import type { WrittenSession } from './writing-contract';

/** Brings everything typed before the full field was there into it. */
export class WritingHandover {
  readonly #context: WritingContext;
  readonly #starts: WritingStarts;
  readonly #writers = new Map<string, number>();

  constructor(context: WritingContext, starts: WritingStarts) {
    this.#context = context;
    this.#starts = starts;
  }

  /** Puts on the board what a reload has left. */
  goOnWithBegun(): void {
    const { writing, desk, begun } = this.#context;
    const session = desk?.session ?? null;
    if (writing === null || session === null) return;
    for (const text of begun) {
      if (!isTaken(text, session)) this.#bringBack(text, session, writing);
    }
    this.#context.begun = [];
    this.#forgetOnceSafe();
  }

  /** What is left for a reload may only go once the browser or the server has it as a change. */
  #forgetOnceSafe(): void {
    const { writing, desk, surroundings } = this.#context;
    const session = desk?.session ?? null;
    const stored = surroundings.begun.read();
    if (session === null || stored.length === 0) return;
    const given = stored.map((text) => {
      const writer = this.#writers.get(placeOf(text));
      return writer === undefined ? text : { ...text, writer };
    });
    this.#context.handed = given;
    // Until the change is safe, a reload can bring back either of the two, or both.
    if (this.#writers.size > 0) surroundings.begun.write(given);
    writing?.save();
    const isOther = ({ object, field, text }: BegunText): boolean =>
      !given.some((one) => one.object === object && one.field === field && one.text === text);
    void session.whenSafe().then(() => {
      this.#context.handed = this.#context.handed.filter(isOther);
      surroundings.begun.write(surroundings.begun.read().filter(isOther));
    });
  }

  #bringBack(text: BegunText, session: WrittenSession, full: WritingDesk): void {
    const { object, field, text: typed } = text;
    const known = session.view.get(object);
    const target = targetOf(text, known);
    if (target === null) {
      session.keepText({ object, field, content: plainContent(typed) }, 'deleted');
      return;
    }
    this.#take({
      intent: { type: 'write', object: target, field, draft: target !== known, caret: 'end' },
      isInvitation: false,
      host: null,
      typed: restored(text),
      isLeft: true,
    });
    full.end();
  }

  /** Remembers who has written the text, so that a reload can find it in the object. */
  #take(text: EarlyText, keepsFocus?: boolean): boolean {
    const { goesBeside, writer } = this.#starts.take(text, keepsFocus);
    const { object, field } = text.intent;
    if (writer !== null && !goesBeside) {
      this.#writers.set(placeOf({ object: object.id, field }), writer);
    }
    return goesBeside;
  }

  /** The full field takes over as soon as it is there and no text is held. */
  handOver(): void {
    const { writing, early, surroundings } = this.#context;
    if (writing === null || early === null || early.isHeld) return;
    if (this.#waitsForGesture()) return;
    const keys = early.takeKeys();
    const { activeElement } = document;
    const isElsewhere = !isFree(activeElement);
    const chosen = surroundings.engineState.value?.selection ?? [];
    const { isOpen } = early;
    const left = this.#passOn(early, writing);
    this.#context.early = null;
    this.#forgetOnceSafe();
    const last = left.at(-1);
    if (last !== undefined && !isOpen) {
      this.#goOnAfter(last, chosen, isElsewhere ? activeElement : null);
      replayKeys(keys);
    }
    this.#waitForMore(writing, isElsewhere);
  }

  /** A new object is chosen, which would get in the way of whoever is drawing the next one. */
  #waitsForGesture(): boolean {
    const { engineState } = this.#context.surroundings;
    if (engineState.value === null || engineState.value.gesture === 'none') return false;
    watch(
      () => engineState.value?.gesture,
      () => {
        this.handOver();
      },
      { once: true },
    );
    return true;
  }

  /** Returns what the person had finished already. */
  #passOn(early: EarlyWriting, full: WritingDesk): readonly WriteIntent[] {
    const goesOn = early.hasFocus || this.#hasLostFocus();
    const left: WriteIntent[] = [];
    early.handOver((text) => {
      if (this.#isGone(text.intent)) {
        this.#keepAside(text);
        return;
      }
      const goesBeside = this.#take(text, text.isLeft || !goesOn);
      if (!text.isLeft) return;
      full.end();
      // A new note is chosen by itself.
      left.push({ ...text.intent, draft: text.intent.draft || goesBeside });
    }, goesOn);
    return left;
  }

  /** Somebody else has deleted the object or the part of it that had the text. */
  #isGone({ object, field, draft }: WriteIntent): boolean {
    const known = objectOnBoard(this.#context, object.id);
    return !draft && (known === undefined || !acceptsField(known, field));
  }

  #keepAside({ intent: { object, field }, typed }: EarlyText): void {
    const text = charactersOf(typed);
    if (text === '') return;
    const content = plainContent(text);
    this.#context.desk?.session?.keepText({ object: object.id, field, content }, 'deleted');
  }

  /** The person has not turned to anything else, so the full field takes the focus. */
  #hasLostFocus(): boolean {
    const tool = this.#context.surroundings.engineState.value?.tool ?? 'select';
    return tool === 'select' && isNowhere(document.activeElement);
  }

  #waitForMore(full: WritingDesk, isElsewhere: boolean): void {
    const { surroundings, candidate } = this.#context;
    if (!surroundings.mayEdit.value) full.interrupt();
    else this.#starts.waitIn(full.object === null && !isElsewhere ? candidate.value : null);
  }

  /** As if the text had been on the board at the moment the person finished it. */
  #goOnAfter(
    { object, draft }: WriteIntent,
    chosen: readonly Id[],
    elsewhere: Element | null,
  ): void {
    const engine = this.#context.desk?.engine;
    if (chosen.length > 0) engine?.select(chosen);
    else if (!draft) engine?.select([object.id]);
    if (elsewhere === null) engine?.focus();
    else if (elsewhere instanceof HTMLElement) elsewhere.focus({ preventScroll: true });
  }
}

function placeOf({ object, field }: Pick<BegunText, 'object' | 'field'>): string {
  return `${object}/${field}`;
}

/** The change may have been saved although the page has gone before it knew. */
function isTaken({ object, field, writer }: BegunText, { view }: WrittenSession): boolean {
  const target = view.get(object);
  const text = target === undefined ? undefined : textOf(target, field);
  return writer !== undefined && text !== undefined && hasWritten(text, writer);
}

/** The page learns about the selection with the next picture. */
function replayKeys(keys: readonly KeyboardEvent[]): void {
  if (keys.length === 0) return;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      for (const key of keys) {
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', key));
      }
    });
  });
}
