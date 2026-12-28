import { emptyTextField, type DocumentView, type Id, type OwnText } from '@zukumi/model';
import type { StoredHiddenNote } from '../rounds/hidden-storage';
import type { LateStep } from '../rounds/late-note';
import type { SafeKeeping } from './safe-keeping';
import type { Gesture } from './session-contract';
import type { SessionStatus } from './session-status';

export interface LateNotesPorts {
  readonly view: DocumentView;
  readonly status: SessionStatus;
  readonly keeping: SafeKeeping;
  readonly newId: () => Id;
  readonly perform: (gesture: Gesture) => void;
}

/** Own hidden notes whose last version came after the reveal. */
export class LateNotes {
  readonly #ports: LateNotesPorts;

  constructor(ports: LateNotesPorts) {
    this.#ports = ports;
  }

  /** The others are in view, and a version of the person came too late for that. */
  async settle(note: StoredHiddenNote, step: LateStep): Promise<void> {
    const { id, content } = note.draft;
    if (step.type === 'ask') {
      this.#ask(note);
      return;
    }
    const { keeping } = this.#ports;
    if (step.type === 'delete') this.#deleteAsSeen(id);
    if (content !== null) {
      const text = { object: id, field: 'text', content };
      if (step.type === 'keep') keeping.keepText(text, step.cause);
      if (step.type === 'replace') await this.#replace(text, step.note);
    }
    keeping.forgetOnceStored(id);
  }

  /** Whether an earlier attempt has put the note on the board, although its answer was lost. */
  isAdded({ addedAs }: StoredHiddenNote): boolean {
    return addedAs !== null && this.#ports.view.get(addedAs) !== undefined;
  }

  /** The server no longer takes the note, so the person can only keep its text. */
  keep({ draft: { id, content } }: StoredHiddenNote): void {
    const { keeping } = this.#ports;
    if (content !== null) keeping.keepText({ object: id, field: 'text', content }, 'too_late');
    keeping.forgetOnceStored(id);
  }

  /** Somebody may be changing the object right now, and then it stays. */
  #deleteAsSeen(id: Id): void {
    const { view, perform } = this.#ports;
    const object = view.get(id);
    if (object === undefined) return;
    const ifUnchangedSince = Math.max(object.createdSeq, ...Object.values(object.changedSeqs));
    perform({ operations: [{ op: 'delete', object: id, ifUnchangedSince }] });
  }

  #ask(note: StoredHiddenNote): void {
    const { status, keeping, newId } = this.#ports;
    const others = status.state.lateNotes.filter(({ draft }) => draft.id !== note.draft.id);
    const kept = { ...note, addedAs: note.addedAs ?? newId() };
    status.update({ lateNotes: [...others, kept] });
    keeping.storeHidden({ put: [kept] });
  }

  async #replace(
    text: OwnText,
    note: Extract<LateStep, { type: 'replace' }>['note'],
  ): Promise<void> {
    const { textUpdateFrom } = await import('@zukumi/model/text');
    const { object } = text;
    const field = note.texts['text'] ?? emptyTextField(object);
    const { generation } = field;
    const update = textUpdateFrom(text.content, field);
    this.#ports.perform({
      operations: [{ op: 'text', object, field: 'text', generation, update }],
      texts: [text],
    });
  }
}
