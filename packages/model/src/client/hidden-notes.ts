import { type Id } from '../base.ts';
import { note as noteKind } from '../kinds/note.ts';
import { withProps } from '../object-changes.ts';
import { type BoardObject, type ObjectOf } from '../objects.ts';
import { type Operation } from '../operations.ts';
import { plainText, type RichText, type TextField } from '../rich-text.ts';
import { type HiddenNote, type HiddenNoteDraft, type HiddenResult } from '../round.ts';
import { type DocumentView } from './index.ts';
import { visibleObject, waitingChanges } from './layers.ts';
import { type OwnText } from './queue.ts';

/** A waiting version as the browser keeps it. */
export interface WaitingHiddenNote {
  readonly draft: HiddenNoteDraft;
  /** Whether the server has saved an earlier version. */
  readonly wasSaved: boolean;
}

/** The server did not take the latest version of a note. */
export interface RefusedHiddenNote extends WaitingHiddenNote {
  readonly status: Exclude<HiddenResult['status'], 'saved' | 'outdated'>;
}

/** What only a page that knows the text format and the board can say about a note. */
export interface HiddenNoteSurroundings {
  /** Layer above everything else. */
  readonly order: string;
  readonly textField: (content: RichText, note: Id) => TextField;
}

/**
 * Notes only their writer may read, as long as the round hides them. They look like ordinary notes
 * and never become part of the document of the board.
 */
export interface HiddenNotes {
  has(id: Id): boolean;
  /**
   * What the server has saved for the person. Newer versions that still wait stay, and so do notes it
   * has confirmed while the list was on its way.
   */
  receiveSaved(
    round: Id,
    notes: readonly HiddenNote[],
    surroundings: HiddenNoteSurroundings,
    confirmed?: ReadonlySet<Id>,
  ): ReadonlySet<Id>;
  /** Versions the browser has kept until now. */
  receiveWaiting(
    notes: readonly WaitingHiddenNote[],
    surroundings: HiddenNoteSurroundings,
  ): ReadonlySet<Id>;
  /** Hides notes the server refused to show to everybody. */
  adopt(round: Id, notes: readonly ObjectOf<'note'>[]): readonly WaitingHiddenNote[];
  /**
   * Applies operations on hidden notes, and on new ones of the given round. Returns the versions to
   * send.
   */
  apply(
    round: Id | null,
    operations: readonly Operation[],
    texts: readonly OwnText[],
  ): readonly WaitingHiddenNote[];
  /** Refused notes stay in view until the round is forgotten. */
  receiveResults(results: readonly HiddenResult[]): {
    changed: ReadonlySet<Id>;
    refused: readonly RefusedHiddenNote[];
  };
  waiting(): readonly WaitingHiddenNote[];
  /** Takes a note away that will never be shown to anybody. */
  drop(id: Id): void;
  /**
   * Everything without a waiting version disappears, because the board shows it now. Only a round that
   * goes on keeps its notes.
   */
  forget(current?: Id | null): ReadonlySet<Id>;
  /** The board with the own notes in place of their sheets. */
  over(board: DocumentView): DocumentView;
}

type Note = ObjectOf<'note'>;

interface Kept {
  readonly round: Id;
  /** Last version with content, also of a deleted note. */
  readonly note: Note;
  readonly isDeleted: boolean;
  readonly version: number;
  readonly isWaiting: boolean;
  readonly wasSaved: boolean;
}

export function createHiddenNotes(): HiddenNotes {
  return new KeptNotes();
}

class KeptNotes implements HiddenNotes {
  readonly #kept = new Map<Id, Kept>();

  has(id: Id): boolean {
    return this.#kept.has(id);
  }

  receiveSaved(
    round: Id,
    notes: readonly HiddenNote[],
    surroundings: HiddenNoteSurroundings,
    confirmed: ReadonlySet<Id> = new Set(),
  ): ReadonlySet<Id> {
    const changed = new Set<Id>();
    const saved = new Set([...notes.map(({ id }) => id), ...confirmed]);
    for (const [id, { isWaiting }] of this.#kept) {
      if (isWaiting || saved.has(id)) continue;
      this.#kept.delete(id);
      changed.add(id);
    }
    for (const { frame, ...draft } of notes) {
      const known = this.#kept.get(draft.id);
      if (known !== undefined && known.version >= draft.version) {
        this.#kept.set(draft.id, { ...known, wasSaved: true });
        continue;
      }
      if (draft.content === null) continue;
      const note = noteFrom(draft, draft.content, frame, surroundings);
      this.#kept.set(draft.id, { ...keptFrom(draft, note), round, wasSaved: true });
      changed.add(draft.id);
    }
    return changed;
  }

  receiveWaiting(
    notes: readonly WaitingHiddenNote[],
    surroundings: HiddenNoteSurroundings,
  ): ReadonlySet<Id> {
    for (const { draft, wasSaved } of notes) {
      const content = draft.content ?? { type: 'doc', content: [{ type: 'paragraph' }] };
      const note = noteFrom(draft, content, null, surroundings);
      this.#kept.set(draft.id, { ...keptFrom(draft, note), isWaiting: true, wasSaved });
    }
    return new Set(notes.map(({ draft }) => draft.id));
  }

  adopt(round: Id, notes: readonly Note[]): readonly WaitingHiddenNote[] {
    return notes.map((note) =>
      this.#change({
        round,
        note,
        isDeleted: false,
        version: 0,
        isWaiting: true,
        wasSaved: false,
      }),
    );
  }

  apply(
    round: Id | null,
    operations: readonly Operation[],
    texts: readonly OwnText[],
  ): readonly WaitingHiddenNote[] {
    // As another kind it would have to be shown to everybody.
    const allowed = operations.filter(({ op }) => op !== 'convert');
    const ids = new Set(allowed.map(({ object }) => object));
    const changes = waitingChanges([{ transaction: { operations: allowed }, texts }], ids);
    return [...ids].flatMap((id) => {
      const known = this.#kept.get(id);
      const before = known?.isDeleted === false ? known.note : undefined;
      const after = visibleObject(before, known?.note, changes.get(id) ?? []);
      const note = after?.kind === 'note' ? after : known?.note;
      const noteRound = known?.round ?? round;
      if (note === undefined || noteRound === null) return [];
      return [
        this.#change({
          round: noteRound,
          note,
          isDeleted: after === undefined,
          version: known?.version ?? 0,
          isWaiting: true,
          wasSaved: known?.wasSaved ?? false,
        }),
      ];
    });
  }

  receiveResults(results: readonly HiddenResult[]): {
    changed: ReadonlySet<Id>;
    refused: readonly RefusedHiddenNote[];
  } {
    const changed = new Set<Id>();
    const refused: RefusedHiddenNote[] = [];
    for (const { id, version, status, place } of results) {
      const kept = this.#kept.get(id);
      if (kept === undefined) continue;
      const wasSaved = kept.wasSaved || status === 'saved';
      // A later version is on its way and gets an answer of its own.
      if (version < kept.version) {
        this.#kept.set(id, { ...kept, wasSaved });
        continue;
      }
      const isMoved = status === 'saved' && place !== null;
      const note = isMoved ? (withProps(kept.note, { ...place }) as Note) : kept.note;
      this.#kept.set(id, { ...kept, note, isWaiting: false, wasSaved });
      if (isMoved) changed.add(id);
      if (kept.isWaiting && status !== 'saved' && status !== 'outdated') {
        refused.push({ ...waitingFrom(kept), status });
      }
    }
    return { changed, refused };
  }

  waiting(): readonly WaitingHiddenNote[] {
    return [...this.#kept.values()].filter(({ isWaiting }) => isWaiting).map(waitingFrom);
  }

  drop(id: Id): void {
    this.#kept.delete(id);
  }

  forget(current: Id | null = null): ReadonlySet<Id> {
    const gone = [...this.#kept]
      .filter(([, { isWaiting, round }]) => !isWaiting && round !== current)
      .map(([id]) => id);
    for (const id of gone) this.#kept.delete(id);
    return new Set(gone);
  }

  over(board: DocumentView): DocumentView {
    return new Overlay(board, this.#kept);
  }

  /** The next version of the note. */
  #change(kept: Kept): WaitingHiddenNote {
    const next = { ...kept, version: kept.version + 1 };
    this.#kept.set(kept.note.id, next);
    return waitingFrom(next);
  }
}

/** Always up to date, because it only asks the board and the notes. */
class Overlay implements DocumentView {
  readonly #board: DocumentView;
  readonly #kept: ReadonlyMap<Id, Kept>;

  constructor(board: DocumentView, kept: ReadonlyMap<Id, Kept>) {
    this.#board = board;
    this.#kept = kept;
  }

  get size(): number {
    let { size } = this.#board;
    for (const [id, { isDeleted }] of this.#kept) {
      size += Number(!isDeleted) - Number(this.#board.get(id) !== undefined);
    }
    return size;
  }

  get(id: Id): BoardObject | undefined {
    const kept = this.#kept.get(id);
    if (kept === undefined) return this.#board.get(id);
    return kept.isDeleted ? undefined : kept.note;
  }

  *ids(): Iterable<Id> {
    for (const id of this.#board.ids()) if (!this.#kept.has(id)) yield id;
    for (const [id, { isDeleted }] of this.#kept) if (!isDeleted) yield id;
  }
}

export function isEmptyDraft({ content }: HiddenNoteDraft): boolean {
  return content === null || plainText(content).trim() === '';
}

function noteFrom(
  { id, place, look }: Pick<HiddenNoteDraft, 'id' | 'place' | 'look'>,
  content: RichText,
  parent: Id | null,
  { order, textField }: HiddenNoteSurroundings,
): Note {
  return {
    id,
    kind: 'note',
    props: { ...noteKind.defaults(), ...look, ...place, order, parent },
    texts: { text: textField(content, id) },
    createdSeq: 0,
    changedSeqs: {},
  };
}

function keptFrom({ round, version, content }: HiddenNoteDraft, note: Note): Kept {
  return {
    round,
    note,
    isDeleted: content === null,
    version,
    isWaiting: false,
    wasSaved: false,
  };
}

function waitingFrom({ round, note, isDeleted, version, wasSaved }: Kept): WaitingHiddenNote {
  const { x, y, format, scale, color } = note.props;
  const content = isDeleted ? null : (note.texts.text?.content ?? null);
  return {
    draft: {
      round,
      id: note.id,
      version,
      place: { x, y },
      look: { format, scale, color },
      content,
    },
    wasSaved,
  };
}
