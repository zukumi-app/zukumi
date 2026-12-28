import type { Id } from '@zukumi/model';
import { watch } from 'vue';
import { isFree } from '../keyboard/free-focus';
import { targetOf } from './begun-drafts';
import type { BegunText } from './begun-texts';
import type { EarlyWriting, WriteIntent } from './early-writing';
import { plainContent } from './start-text';
import type { WritingContext } from './writing-context';
import type { WritingDesk } from './writing-desk';
import type { WritingStarts } from './writing-starts';
import type { WrittenSession } from './writing-contract';

/** Brings everything typed before the full field was there into it. */
export class WritingHandover {
  readonly #context: WritingContext;
  readonly #starts: WritingStarts;

  constructor(context: WritingContext, starts: WritingStarts) {
    this.#context = context;
    this.#starts = starts;
  }

  /** Puts on the board what a reload has left. */
  goOnWithBegun(): void {
    const { writing, desk, begun } = this.#context;
    const session = desk?.session ?? null;
    if (writing === null || session === null) return;
    for (const text of begun) this.#bringBack(text, session, writing);
    this.#context.begun = [];
    this.#forgetOnceSafe();
  }

  /** What is left for a reload may only go once the browser or the server has it as a change. */
  #forgetOnceSafe(): void {
    const { writing, desk, surroundings } = this.#context;
    const session = desk?.session ?? null;
    const given = surroundings.begun.read();
    if (session === null || given.length === 0) return;
    this.#context.handed = given;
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
    this.#starts.take({
      intent: { type: 'write', object: target, field, draft: target !== known, caret: 'end' },
      isInvitation: false,
      host: null,
      typed: { text: typed, anchor: typed.length, head: typed.length, held: [] },
      isLeft: true,
    });
    full.end();
  }

  /** The full field takes over as soon as it is there and nobody is in the middle of a character. */
  handOver(): void {
    const { writing, early, surroundings } = this.#context;
    if (writing === null || early === null || this.#waitsForGesture()) return;
    const keys = early.takeKeys();
    const { activeElement } = document;
    const isElsewhere = !isFree(activeElement);
    const chosen = surroundings.engineState.value?.selection ?? [];
    const { isOpen } = early;
    const left = this.#passOn(early, writing);
    if (left === null) return;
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

  /** Returns what the person had finished already, `null` while an input method composes. */
  #passOn(early: EarlyWriting, full: WritingDesk): readonly WriteIntent[] | null {
    const { hasFocus } = early;
    const left: WriteIntent[] = [];
    const isDone = early.handOver((text) => {
      const goesBeside = this.#starts.take(text, text.isLeft || !hasFocus);
      if (!text.isLeft) return;
      full.end();
      // A new note is chosen by itself.
      left.push({ ...text.intent, draft: text.intent.draft || goesBeside });
    });
    return isDone ? left : null;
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
