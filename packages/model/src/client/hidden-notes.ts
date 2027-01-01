import type { Id, Point } from '../base.ts';
import { note as noteKind } from '../kinds/note.ts';
import type { NoteOrigin } from '../note-origin.ts';
import type { ObjectOf } from '../objects.ts';
import type { SentOperation } from '../operations.ts';
import { plainText, type RichText, type TextField } from '../rich-text.ts';
import type { HiddenNote, HiddenNoteDraft, HiddenResult } from '../round.ts';
import { isSameValue } from '../values.ts';
import { Overlay } from './hidden-overlay.ts';
import type { DocumentView } from './index.ts';
import { visibleObject, waitingChanges } from './layers.ts';
import type { OwnText } from './queue.ts';
import { confirmedOrigin, continuedOrigin, newOrigin } from './origins.ts';
import { sentSince, withSent, type SentText, type SentTexts } from './sent-texts.ts';

/** A waiting version as the browser keeps it. */
export interface WaitingHiddenNote {
  readonly draft: HiddenNoteDraft;
  /** Whether the server has saved an earlier version. */
  readonly wasSaved: boolean;
  /** Texts of this browser the server may have. Any other one was written elsewhere. */
  readonly sent?: readonly SentText[];
  /** Missing in what older pages have left. */
  readonly origin?: NoteOrigin;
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
  has: (id: Id) => boolean;
  /**
   * What the server has saved for the person. Newer versions that still wait stay, and so do notes it
   * has confirmed while the list was on its way.
   */
  receiveSaved: (
    round: Id,
    notes: readonly HiddenNote[],
    surroundings: HiddenNoteSurroundings,
    confirmed?: ReadonlySet<Id>,
  ) => ReadonlySet<Id>;
  /** Versions the browser has kept until now. */
  receiveWaiting: (
    notes: readonly WaitingHiddenNote[],
    surroundings: HiddenNoteSurroundings,
  ) => ReadonlySet<Id>;
  /** Hides notes the server refused to show to everybody. */
  adopt: (round: Id, notes: readonly ObjectOf<'note'>[]) => readonly WaitingHiddenNote[];
  /**
   * Applies operations on hidden notes, and on new ones of the given round. Returns the versions to
   * send.
   */
  apply: (
    round: Id | null,
    operations: readonly SentOperation[],
    texts: readonly OwnText[],
  ) => readonly WaitingHiddenNote[];
  /** Refused notes stay in view until the round is forgotten. */
  receiveResults: (results: readonly HiddenResult[]) => {
    changed: ReadonlySet<Id>;
    refused: readonly RefusedHiddenNote[];
  };
  waiting: () => readonly WaitingHiddenNote[];
  /** Whether another tab was faster, and it is not known yet what it has saved. */
  isBeaten: (id: Id) => boolean;
  /** Versions that are not what the server has. Everyone is handed out once, to go on as a new note. */
  takeLost: () => readonly ObjectOf<'note'>[];
  /** Takes a note away that will never be shown to anybody. */
  drop: (id: Id) => void;
  /**
   * Everything without a waiting version disappears, because the board shows it now. Only a round that
   * goes on keeps its notes.
   */
  forget: (current?: Id | null) => ReadonlySet<Id>;
  /** The board with the own notes in place of their sheets. */
  over: (board: DocumentView) => DocumentView;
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
  /** Another tab has saved something under the same number. */
  readonly isBeaten: boolean;
  /** Whether the text may differ from the last version the server has confirmed. */
  readonly hasNewText: boolean;
  readonly sent: SentTexts;
  readonly origin: NoteOrigin | undefined;
  /** An earlier page has made the version, and another tab may go on from it as well. */
  readonly isTakenOver: boolean;
}

/** A note before its first version. */
interface NewNote extends Omit<Kept, 'note' | 'round'> {
  readonly note: undefined;
  readonly round: Id | null;
}

/** Every id has to be a new one. */
export function createHiddenNotes(newId: () => Id): HiddenNotes {
  return new KeptNotes(newId);
}

class KeptNotes implements HiddenNotes {
  readonly #kept = new Map<Id, Kept>();
  readonly #lost: Note[] = [];
  readonly #newId: () => Id;

  constructor(newId: () => Id) {
    this.#newId = newId;
  }

  has(id: Id): boolean {
    return this.#kept.has(id);
  }

  receiveSaved(
    round: Id,
    notes: readonly HiddenNote[],
    surroundings: HiddenNoteSurroundings,
    confirmed: ReadonlySet<Id> = new Set(),
  ): ReadonlySet<Id> {
    const changed = this.#dropAllBut(new Set([...notes.map(({ id }) => id), ...confirmed]));
    for (const { frame, ...draft } of notes) {
      const note =
        draft.content === null ? null : noteFrom(draft, draft.content, frame, surroundings);
      if (this.#takeSaved(round, draft, note)) changed.add(draft.id);
    }
    return changed;
  }

  /** What still waits stays as well. */
  #dropAllBut(saved: ReadonlySet<Id>): Set<Id> {
    const dropped = new Set<Id>();
    for (const [id, kept] of this.#kept) {
      if (kept.isWaiting || saved.has(id)) continue;
      if (kept.isBeaten) this.#loseOwn(kept, null);
      this.#kept.delete(id);
      dropped.add(id);
    }
    return dropped;
  }

  /** Returns whether anything looks different now. */
  #takeSaved(round: Id, draft: HiddenNoteDraft, note: Note | null): boolean {
    const known = this.#kept.get(draft.id);
    const wasBeaten = known !== undefined && isBeatenFor(known);
    if (wasBeaten) {
      this.#loseOwn(known, note);
      this.#kept.set(draft.id, { ...known, isDeleted: note === null, isBeaten: false });
    } else if (known !== undefined && known.version >= draft.version) {
      this.#stayWith(known, draft.version, note);
      return false;
    }
    if (note === null) return wasBeaten;
    if (known?.isWaiting === true) {
      // The answer tells whether the server has had this version before the other one.
      if (known.origin !== undefined) return false;
      this.#loseOwn(known, note);
    }
    const origin = confirmedOrigin(known?.origin, draft.version, this.#newId);
    this.#kept.set(draft.id, { ...keptFrom(draft, note), round, wasSaved: true, origin });
    return true;
  }

  receiveWaiting(
    notes: readonly WaitingHiddenNote[],
    surroundings: HiddenNoteSurroundings,
  ): ReadonlySet<Id> {
    for (const { draft, wasSaved, sent, origin } of notes) {
      const content = draft.content ?? { type: 'doc', content: [{ type: 'paragraph' }] };
      const note = noteFrom(draft, content, null, surroundings);
      this.#kept.set(draft.id, {
        ...keptFrom(draft, note),
        isWaiting: true,
        wasSaved,
        hasNewText: true,
        sent,
        origin,
        isTakenOver: true,
      });
    }
    return new Set(notes.map(({ draft }) => draft.id));
  }

  adopt(round: Id, notes: readonly Note[]): readonly WaitingHiddenNote[] {
    return notes.map((note) =>
      this.#change({ ...newNote(round, this.#newId), round, note, isDeleted: false }),
    );
  }

  apply(
    round: Id | null,
    operations: readonly SentOperation[],
    texts: readonly OwnText[],
  ): readonly WaitingHiddenNote[] {
    // As another kind it would have to be shown to everybody.
    const allowed = operations.filter(({ op }) => op !== 'convert');
    const ids = new Set(allowed.map(({ object }) => object));
    const changes = waitingChanges([{ transaction: { operations: allowed }, texts }], ids);
    return [...ids].flatMap((id) => {
      const known = this.#kept.get(id) ?? newNote(round, this.#newId);
      const next = withWaiting(known, changes.get(id) ?? []);
      return next === undefined ? [] : [this.#change(next)];
    });
  }

  receiveResults(results: readonly HiddenResult[]): {
    changed: ReadonlySet<Id>;
    refused: readonly RefusedHiddenNote[];
  } {
    const changed = new Set<Id>();
    const refused: RefusedHiddenNote[] = [];
    for (const result of results) {
      const { id, status, place } = result;
      const kept = this.#kept.get(id);
      if (kept === undefined) continue;
      this.#kept.set(id, withAnswer(kept, result, this.#newId));
      // A later version is on its way and gets an answer of its own.
      if (result.version < kept.version) continue;
      if (status === 'saved' && place !== null) changed.add(id);
      refused.push(...refusalsOf(kept, status));
    }
    return { changed, refused };
  }

  waiting(): readonly WaitingHiddenNote[] {
    return [...this.#kept.values()].filter(({ isWaiting }) => isWaiting).map(waitingFrom);
  }

  isBeaten(id: Id): boolean {
    const kept = this.#kept.get(id);
    return kept !== undefined && isBeatenFor(kept);
  }

  takeLost(): readonly Note[] {
    return this.#lost.splice(0);
  }

  drop(id: Id): void {
    this.#kept.delete(id);
  }

  forget(current: Id | null = null): ReadonlySet<Id> {
    const gone = [...this.#kept]
      .filter(([, { isWaiting, isBeaten, round }]) => !isWaiting && !isBeaten && round !== current)
      .map(([id]) => id);
    for (const id of gone) this.#kept.delete(id);
    return new Set(gone);
  }

  over(board: DocumentView): DocumentView {
    return new Overlay(board, this.#kept);
  }

  /** The version of the other tab gives way to the one that is on its way, if the server lets it. */
  #stayWith(known: Kept, version: number, theirs: Note | null): void {
    if (known.isBeaten && known.origin !== undefined) return;
    if (known.isBeaten && known.version > version && theirs !== null) {
      this.#lose(theirs, false, known.isDeleted ? null : known.note);
    }
    this.#kept.set(known.note.id, { ...known, wasSaved: true, isBeaten: false });
  }

  /** A note that was only moved or coloured must not bring back a text the person has replaced. */
  #loseOwn({ note, isDeleted, hasNewText }: Kept, theirs: Note | null): void {
    if (hasNewText) this.#lose(note, isDeleted, theirs);
  }

  /** Remembers a version unless it says nothing the other one does not say as well. */
  #lose(note: Note, isDeleted: boolean, other: Note | null): void {
    if (!isDeleted && saysMore(note, other)) this.#lost.push(note);
  }

  /** The next version of the note. */
  #change(kept: Kept): WaitingHiddenNote {
    const version = kept.version + 1;
    const sent = withSent(kept.sent, { version, content: contentOf(kept) });
    const origin = kept.isTakenOver ? continuedOrigin(kept, this.#newId) : kept.origin;
    const next = { ...kept, version, sent, origin, isTakenOver: false };
    this.#kept.set(kept.note.id, next);
    return waitingFrom(next);
  }
}

/** Another tab was faster, and nothing newer is on its way. */
function isBeatenFor({ isBeaten, isWaiting }: Kept): boolean {
  return isBeaten && !isWaiting;
}

function saysMore(note: Note, other: Note | null): boolean {
  const mine = note.texts['text']?.content;
  const theirs = other?.texts['text']?.content;
  if (mine === undefined || plainText(mine).trim() === '') return false;
  if (theirs === undefined) return true;
  const [own, text] = [plainText(mine), plainText(theirs)];
  return own === text ? !isSameValue(mine, theirs) : !text.includes(own);
}

function newNote(round: Id | null, newId: () => Id): NewNote {
  return {
    round,
    note: undefined,
    isDeleted: true,
    version: 0,
    isWaiting: true,
    wasSaved: false,
    isBeaten: false,
    hasNewText: true,
    sent: [],
    origin: newOrigin(newId),
    isTakenOver: false,
  };
}

/** The note with the changes on top, or nothing if there is no note or no round to keep it for. */
function withWaiting(
  known: Kept | NewNote,
  changes: Parameters<typeof visibleObject>[2],
): Kept | undefined {
  const { round, note: last, isDeleted, hasNewText } = known;
  const after = visibleObject(isDeleted ? undefined : last, last, changes);
  const note = after?.kind === 'note' ? after : last;
  if (note === undefined || round === null) return undefined;
  return {
    ...known,
    round,
    note,
    isDeleted: after === undefined,
    isWaiting: true,
    hasNewText: hasNewText || isDeleted || !isSameText(last, note),
  };
}

function withAnswer(kept: Kept, result: HiddenResult, newId: () => Id): Kept {
  if (result.status === 'saved') return withSaved(kept, result, newId);
  // What the server has had before is not missing, even if another text has replaced it.
  const hadIt = result.wasSaved === true;
  const isBeaten = result.status === 'outdated' && isOpen(kept);
  const wasSaved = kept.wasSaved || hadIt;
  if (result.version < kept.version) {
    return { ...kept, wasSaved, isBeaten: kept.isBeaten || (isBeaten && !hadIt) };
  }
  return { ...kept, wasSaved, isBeaten, isWaiting: false, hasNewText: kept.hasNewText && !hadIt };
}

function withSaved(kept: Kept, { version, place }: HiddenResult, newId: () => Id): Kept {
  const sent = sentSince(kept.sent, { version, content: contentOf(kept) }, kept.version);
  const isLatest = version >= kept.version;
  // The versions after it were sent without an origin as well.
  const hasOrigin = isLatest || kept.origin !== undefined;
  const origin = hasOrigin ? confirmedOrigin(kept.origin, version, newId) : undefined;
  const saved = { ...kept, sent, origin, wasSaved: true };
  if (!isLatest) return saved;
  const note = place === null ? kept.note : movedTo(kept.note, place);
  return { ...saved, note, isWaiting: false, isBeaten: false, hasNewText: false };
}

function isSameText(one: Note | undefined, other: Note): boolean {
  return isSameValue(one?.texts['text']?.content, other.texts['text']?.content);
}

function movedTo(note: Note, place: Point): Note {
  return { ...note, props: { ...note.props, ...place } };
}

function isRefusal(status: HiddenResult['status']): status is RefusedHiddenNote['status'] {
  return status !== 'saved' && status !== 'outdated';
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
    isBeaten: false,
    hasNewText: false,
    sent: [{ version, content }],
    origin: undefined,
    isTakenOver: false,
  };
}

function contentOf({ note, isDeleted }: Pick<Kept, 'note' | 'isDeleted'>): RichText | null {
  return isDeleted ? null : (note.texts['text']?.content ?? null);
}

function waitingFrom(kept: Kept): WaitingHiddenNote {
  const { round, note, version, wasSaved, sent, origin } = kept;
  const { x, y, format, scale, color } = note.props;
  return {
    draft: {
      round,
      id: note.id,
      version,
      place: { x, y },
      look: { format, scale, color },
      content: contentOf(kept),
    },
    wasSaved,
    ...(sent === undefined ? {} : { sent }),
    ...(origin === undefined ? {} : { origin }),
  };
}

function isOpen({ isWaiting, isBeaten }: Kept): boolean {
  return isWaiting || isBeaten;
}

function refusalsOf(kept: Kept, status: HiddenResult['status']): RefusedHiddenNote[] {
  return isOpen(kept) && isRefusal(status) ? [{ ...waitingFrom(kept), status }] : [];
}
