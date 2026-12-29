import { newObject, objectSize, type Id, type ObjectOf } from '@zukumi/model';
import { isFree } from '../keyboard/free-focus';
import { draftOf } from './begun-texts';
import { objectOnBoard, type WritingContext } from './writing-context';
import type { WritingStarts } from './writing-starts';
import type { WritingBoard } from './writing-contract';

/** The note that lies ready on an empty board, so that the first character already has a place. */
export class WritingInvitation {
  readonly #context: WritingContext;
  readonly #starts: WritingStarts;

  constructor(context: WritingContext, starts: WritingStarts) {
    this.#context = context;
    this.#starts = starts;
  }

  lay(): void {
    const { desk, surroundings, invitation } = this.#context;
    if (desk === null) return;
    const placed = this.newNote(desk);
    if (placed === null) return;
    invitation.value = placed.id;
    // Whoever has already begun with something else keeps the focus.
    if (this.takesFocus()) {
      this.#starts.begin({
        type: 'write',
        object: placed,
        field: 'text',
        draft: true,
        caret: 'end',
      });
      surroundings.invited();
      return;
    }
    const { text } = surroundings.earlyKeys;
    if (text.trim() === '') {
      desk.engine.setDraft(placed);
      return;
    }
    // The text was meant for the note, although the person has gone on since.
    this.#context.begun = [{ object: placed.id, field: 'text', text, draft: draftOf(placed) }];
    surroundings.earlyKeys.close();
  }

  newNote({ engine }: WritingBoard): ObjectOf<'note'> | null {
    const { kind, props } = this.#context.surroundings.templates().note;
    const note = newObject(
      {
        op: 'create',
        object: crypto.randomUUID(),
        kind,
        props: { ...props, x: 0, y: 0, order: 'V00000' },
      },
      null,
      0,
    );
    if (note?.kind !== 'note') return null;
    const { width, height } = objectSize(note);
    const place = engine.freePlace({ width, height: height === 'content' ? width : height });
    return { ...note, props: { ...note.props, ...place } };
  }

  /** Unless the person is about to do something else. */
  takesFocus(): boolean {
    const { engineState } = this.#context.surroundings;
    // Before the first picture nobody can have chosen a tool.
    const tool = engineState.value?.tool ?? 'select';
    return tool === 'select' && isFree(document.activeElement);
  }

  /** The first object is there, whoever has made it. The invitation does not come back. */
  boardChanged(): void {
    const { invitation, desk } = this.#context;
    const size = desk?.session?.view.size ?? 0;
    if (invitation.value === null || size === 0) return;
    const note = invitation.value;
    invitation.value = null;
    if (objectOnBoard(this.#context, note) === undefined) this.#withdraw(note);
  }

  #withdraw(note: Id): void {
    if (this.#isTakenUp(note)) return;
    const { writing, desk } = this.#context;
    if (writing?.object === note) writing.end();
    // Whoever writes in something else goes on, and what they write in stays where it is.
    if (writing === null || writing.object === null) desk?.engine.setDraft(null);
  }

  /** Whoever has begun to write in it goes on, in what becomes a note of their own. */
  #isTakenUp(note: Id): boolean {
    const { early, object } = this.#context;
    if (early === null || object.value === null) return false;
    if (object.value !== note || early.isWritten) return true;
    early.leave();
    return false;
  }
}
