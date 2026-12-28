import { captionsOf, isBlank, type BoardObject, type Id } from '@zukumi/model';
import type { EarlyText, EarlyWriting, WriteIntent } from './early-writing';
import { objectOnBoard, type WritingContext } from './writing-context';
import type { WritingHost } from './writing-contract';

/** Decides in which field and in which object writing begins. */
export class WritingStarts {
  readonly #context: WritingContext;

  constructor(context: WritingContext) {
    this.#context = context;
  }

  begin(intent: WriteIntent, isWaiting = false, host?: WritingHost): void {
    const { surroundings, early } = this.#context;
    if (surroundings.isFixed(intent.object)) return;
    const goesBeside = this.#staysEmpty(intent);
    if (early !== null) {
      if (!isWaiting) this.#beginEarly(early, intent, goesBeside, host);
      return;
    }
    if (!goesBeside) this.#beginFull(intent, isWaiting, host);
    else if (!isWaiting) this.#divert(intent.object, host);
  }

  #beginEarly(
    early: EarlyWriting,
    intent: WriteIntent,
    goesBeside: boolean,
    host: WritingHost | undefined,
  ): void {
    if (goesBeside && host !== undefined) this.#divert(intent.object, host);
    else early.begin(intent, intent.object.id === this.#context.invitation.value, host);
  }

  #beginFull(
    { object, field, draft, caret }: WriteIntent,
    isWaiting: boolean,
    host: WritingHost | undefined,
  ): void {
    const { writing, invitation } = this.#context;
    writing?.begin({
      object,
      field,
      isDraft: draft,
      caret,
      isWaiting,
      isInvitation: object.id === invitation.value,
      ...(host !== undefined && { host }),
    });
  }

  /** Goes on in the full field. Says whether the text has gone to a new note beside the object. */
  take({ intent, isInvitation, host, typed, isLeft }: EarlyText, keepsFocus = true): boolean {
    const { writing, invitation } = this.#context;
    const target = objectOnBoard(this.#context, intent.object.id) ?? intent.object;
    const goesBeside = host === null && this.#staysEmpty({ ...intent, object: target });
    if (goesBeside) this.#divert(target);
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

  /** Listens for the first character of an object, if it is clear where that belongs. */
  waitIn(id: Id | null): void {
    const target = id === null ? undefined : objectOnBoard(this.#context, id);
    const field = target === undefined ? null : this.#nextFieldIn(target);
    if (target !== undefined && field !== null)
      this.begin({ type: 'write', object: target, field, draft: false, caret: 'end' }, true);
  }

  /** The text of an object that goes on with the next character, `null` if that is not clear. */
  #nextFieldIn(target: BoardObject): string | null {
    if (target.kind !== 'connector') return 'text';
    const chosen = this.#context.surroundings.engineState.value?.chosenCaption ?? null;
    if (chosen !== null) return chosen;
    return captionsOf(target).length === 0 ? 'text' : null;
  }

  #staysEmpty({ object, draft }: WriteIntent): boolean {
    const { surroundings } = this.#context;
    return !draft && object.kind === 'note' && hasNoText(object) && surroundings.staysEmpty(object);
  }

  #divert(note: BoardObject, host?: WritingHost): void {
    if (note.kind !== 'note') return;
    if (host === undefined) this.#context.writing?.beginBeside(note);
    else host.next();
    this.#context.surroundings.divertedFromEmpty();
  }
}

function hasNoText({ texts: { text } }: BoardObject): boolean {
  return text === undefined || isBlank(text.content);
}
