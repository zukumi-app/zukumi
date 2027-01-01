import {
  isOneLine,
  textOf,
  tidiedCaption,
  type BoardObject,
  type Id,
  type ObjectOf,
  type Point,
  type TextField as SavedText,
} from '@zukumi/model';
import type { StoredText } from '../connection/queue-storage';
import { startMarksOf } from './cell-look';
import { CellSizing } from './cell-sizing';
import { draftOnConnector, draftOperations, isEmpty, type CurrentWriting } from './current-writing';
import { keepText, keptTextsOf, newlyKept } from './kept-texts';
import { saveMeasuredWidth } from './measured-width';
import { draftAfter } from './next-note';
import type { StartedText } from './start-field';
import type { TextField, TextFieldOptions } from './text-field';
import { toolsFor } from './text-tools';
import type {
  BarCommand,
  CheckedItem,
  WritingDeskOptions,
  WritingHost,
  WritingStart,
} from './writing-contract';
import { WritingDocument } from './writing-document';
import type { WritingKey } from './writing-keys';
import { WritingPhases } from './writing-phases';
import { WritingRoutes } from './writing-routes';

export type { CheckedItem, WritingDeskOptions, WritingHost, WritingStart };

/** What the desk does when something happens in the field. */
type FieldAnswers = Pick<TextFieldOptions, Extract<keyof TextFieldOptions, `on${string}`>>;

const pause = 300;
/** Longer than between two keys, so that the header does not say "saved" for a moment after each. */
const untilCalm = 1_000;

/** Opens and closes the writing field, saves what is typed and leads on to the next note. */
export class WritingDesk {
  readonly #options: WritingDeskOptions;
  readonly #phases: WritingPhases;
  readonly #routes: WritingRoutes;
  readonly #sizing: CellSizing;
  #current: CurrentWriting | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #calm: ReturnType<typeof setTimeout> | undefined;

  constructor(options: WritingDeskOptions) {
    this.#options = options;
    this.#phases = new WritingPhases(options);
    this.#sizing = new CellSizing(options, {
      current: () => this.#current,
      beginStep: () => {
        this.beginStep();
      },
    });
    this.#routes = new WritingRoutes(options, {
      current: () => this.#current,
      begin: (start) => {
        this.begin(start);
      },
      end: () => {
        this.end();
      },
      save: () => {
        this.save();
      },
    });
  }

  /** The object with an open field, also if the field only waits. */
  get object(): Id | null {
    return this.#current?.start.object.id ?? null;
  }

  /** Who writes into the shared text of the open field. */
  get writer(): number | null {
    return this.#current?.document.writer ?? null;
  }

  get isWriting(): boolean {
    return this.#current !== null && !this.#current.isWaiting;
  }

  begin(start: WritingStart): void {
    this.end();
    const { engine, session, openField, labelFor } = this.#options;
    const { object, field, isDraft, isWaiting = false, host } = start;
    const known = session.view.get(object.id);
    const shown = isDraft ? object : (known ?? object);
    const text = textOf(shown, field);
    // Pictures and strokes have no text.
    if (text === undefined) return;
    if (isDraft) engine.setDraft(object);
    const place = { object: object.id, field };
    const document = new WritingDocument(
      place,
      text,
      { id: crypto.randomUUID(), earlier: this.#phases.latestIn(place) },
      () => {
        this.#saveSoon();
      },
    );
    // With the field elsewhere the canvas goes on drawing the text.
    const waits = isWaiting || host !== undefined;
    const writing = engine.beginWriting(object.id, field, { waits });
    const opened = (host?.openField ?? openField)({
      isInFlow: host !== undefined,
      document,
      writing,
      label: labelFor(object),
      startMarks: startMarksOf(shown, field),
      isOneLine: isOneLine(object.kind, field),
      tools: () => toolsFor(session.view.get(object.id) ?? object, field),
      isWaiting,
      ...this.#answersFor(start, () => {
        writing.start();
      }),
    });
    this.#current = {
      start,
      document,
      writing,
      field: opened,
      isDraft,
      isWaiting,
      before: text.content,
      isNewPlace: isDraft && known !== undefined,
      hasNews: false,
      keptBefore: new Set(keptTextsOf(session, document.place).map(({ id }) => id)),
    };
    putCaret(opened, start);
    this.#announce();
  }

  #answersFor(start: WritingStart, showWriting: () => void): FieldAnswers {
    const { object, host } = start;
    let link: string | null = null;
    return {
      onStart: () => {
        if (this.#current === null) return;
        this.#current.isWaiting = false;
        showWriting();
        this.#announce();
      },
      onKey: (key) => this.#routes.takes(start, key),
      onRevert: (direction) => this.#sizing.revert(direction),
      onLook: (command) => this.#sizing.takes(command),
      onFormat: (format) => {
        ({ link } = format.look);
        // Beside a field elsewhere on the page the bar would stand far away from it.
        const isShown = this.isWriting && host === undefined && format.tools.length > 0;
        if (isShown) this.#sizing.show(format);
      },
      onChecked: this.#options.checked,
      onAsk: (wish) => {
        if (host === undefined) this.#options.asked(wish);
        else if (wish === 'link') host.linkAsked(link);
      },
      onFull: this.#options.full,
      onComposed: () => {
        if (this.#current?.hasNews === true) this.boardChanged(new Set([object.id]));
      },
    };
  }

  /** Saves what is left and closes the field. An empty text does not stay on the board. */
  end(): void {
    const current = this.#current;
    if (current === null) return;
    this.save();
    const { object, field } = current.document.place;
    const hasNoText = isEmpty(current.document);
    if (!hasNoText) this.#saveFinalWidth(current);
    this.#close();
    if (current.isDraft) {
      if (current.start.isInvitation !== true) this.#options.engine.setDraft(null);
    } else if (hasNoText && current.start.object.kind === 'text' && field === 'text') {
      this.#options.session.perform({
        operations: [{ op: 'delete', object, onlyIfBlank: true }],
      });
    } else if (hasNoText) this.#removePlace(current);
  }

  /** What others have written at the same time may have made the text wider than anybody has saved. */
  #saveFinalWidth({ document, writing, isDraft }: CurrentWriting): void {
    const { session, isFixed } = this.#options;
    const target = session.view.get(document.place.object);
    if (isDraft || !document.hasChanged || target === undefined || isFixed(target)) return;
    saveMeasuredWidth(session, target.id, writing);
  }

  /** On a connector, an empty text would only be in the way of others. */
  #removePlace({ document, before, isNewPlace }: CurrentWriting): void {
    const { session } = this.#options;
    const { object, field } = document.place;
    const connector = session.view.get(object);
    if (connector?.kind !== 'connector') return;
    const operations = tidiedCaption(connector, field);
    if (operations.length === 0) return;
    // Of a text that nobody has seen, nothing is left that undo could bring back.
    if (isNewPlace || isEmpty({ content: before })) session.applyText(operations, []);
    else session.perform({ operations, selectBefore: [object], selectAfter: [object] });
  }

  /** Something on the board has changed, by whomever. */
  boardChanged(ids: ReadonlySet<Id>): void {
    const current = this.#current;
    if (current === null || !ids.has(current.document.place.object)) return;
    if (current.isDraft) {
      this.#showDraft(current);
      return;
    }
    if (current.field.isComposing) {
      current.hasNews = true;
      return;
    }
    current.hasNews = false;
    this.#showNews(current);
  }

  #showNews(current: CurrentWriting): void {
    const { session, isFixed } = this.#options;
    const { document } = current;
    const { object, field } = document.place;
    const target = session.view.get(object);
    const text = target === undefined ? undefined : textOf(target, field);
    const refusal = newlyKept(session, current)[0]?.cause;
    if (target === undefined || text === undefined) {
      this.#loseObject(document, refusal ?? 'deleted');
    } else if (isFixed(target)) {
      this.interrupt();
    } else if (refusal !== undefined || text.generation !== document.generation) {
      this.#startAgain(current, target, refusal ?? 'text_replaced');
    } else {
      this.#receive(current, target, text);
    }
  }

  #receive(current: CurrentWriting, object: BoardObject, text: SavedText): void {
    const { document } = current;
    const unsent = document.hasUnsent ? document.ownText : null;
    const isReplaced = document.receive(text);
    if (isReplaced && unsent !== null) {
      this.#startAgain(current, object, 'text_replaced', unsent);
    } else this.#sizing.follow();
  }

  /** What others have changed about the object shows before it has its new text. */
  #showDraft({ start }: CurrentWriting): void {
    const { session, engine } = this.#options;
    const draft = draftOnConnector(start, session.view.get(start.object.id));
    if (draft !== null) engine.setDraft(draft);
  }

  /** Puts the caret back into a field that waits, after something else had the focus. */
  resume(): void {
    if (this.#current?.isWaiting === true) this.#current.field.focus('end');
  }

  /** Writes in the field that waits, as if the person had typed it there. */
  insert(text: string): void {
    this.#current?.field.insert(text);
  }

  /** The field has got another place on the page, which costs it the focus. */
  refocus(): void {
    this.#current?.field.refocus();
  }

  /** The person may no longer write here. */
  interrupt(): void {
    if (this.#current === null) return;
    const { isWriting } = this;
    this.end();
    if (isWriting) this.#options.interrupted();
  }

  /**
   * Goes on in a new note, because nobody may change the current one any more. An own note without
   * text does not stay behind. Returns whether one with text does.
   */
  moveOn(own: Id): boolean {
    const current = this.#current;
    if (current === null || current.isDraft) return false;
    const { session } = this.#options;
    const from = session.view.get(current.document.place.object);
    if (from?.kind !== 'note') return false;
    const isUnwritten = isEmpty(current.document);
    if (!this.isWriting) {
      // The first character would come too late for an empty note.
      if (isUnwritten) this.end();
      return false;
    }
    if (!isUnwritten || from.props.author !== own) {
      this.beginBeside(from);
      return true;
    }
    const { x, y } = from.props;
    this.end();
    session.perform({ operations: [{ op: 'delete', object: from.id, onlyIfBlank: true }] });
    this.#beginLike(from, { x, y });
    return false;
  }

  /** Opens a new note next to one that nobody may write in now. */
  beginBeside(note: ObjectOf<'note'>): void {
    const place = this.#options.engine.nextNotePlace(note.id, 'right');
    this.end();
    this.#beginLike(note, place);
  }

  #beginLike(note: ObjectOf<'note'>, place: Point): void {
    const { engine, session } = this.#options;
    const object = draftAfter(note, place, session.view);
    if (object === null) return;
    this.begin({ object, field: 'text', isDraft: true, caret: 'end' });
    engine.camera.ensureVisible(object.id);
  }

  /** Takes back or repeats all that was typed without leaving the field. */
  revertPhase(phase: Id, direction: 'undo' | 'redo'): void {
    this.#phases.revert(phase, direction);
  }

  /** Goes on with what was typed before the field was there. */
  adopt({ text, anchor, head, held, isPasted }: StartedText): void {
    this.#putText({ text, anchor, head, isPasted });
    for (const step of held) {
      if (step.type === 'key') this.#current?.field.press(step.event);
      else this.#putText({ ...step, anchor: step.text.length, head: step.text.length });
    }
  }

  /** What was typed goes the way of the keys. Everything else is put there in one step. */
  #putText({ text, anchor, head, isPasted }: Omit<StartedText, 'held'>): void {
    const isAtEnd = anchor === text.length && head === text.length;
    if (isAtEnd && isPasted !== true) this.#current?.field.type(text);
    else this.#current?.field.write(text, { anchor, head });
  }

  /** Ticks an item of a check list on the board, or opens it again. A step of its own for undo. */
  check(item: CheckedItem): void {
    this.#phases.check(item);
  }

  /** Changes the marked text, or what the next character will look like, or the size of the cell. */
  run(command: BarCommand): void {
    this.#sizing.run(command);
  }

  /** The same as the key, for people without one. */
  press(key: WritingKey): void {
    this.#routes.press(key);
  }

  /** Something else changes while the field is open, a step of its own between two of typing. */
  beginStep(): void {
    if (this.#awaitsText()) return;
    this.save();
    this.#current?.document.beginPhase(crypto.randomUUID());
  }

  stop(): void {
    this.end();
    this.#phases.forgetAll();
  }

  #saveSoon(): void {
    // The first character puts a draft on the board, everything else can wait for a moment.
    const wait = this.#current?.isDraft === true ? 0 : pause;
    this.#options.session.markUnsent(true);
    clearTimeout(this.#calm);
    this.#calm = setTimeout(() => {
      this.#options.session.markUnsent(false);
    }, untilCalm);
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      if (!this.#awaitsText()) this.save();
    }, wait);
  }

  /** Whoever deletes everything to write it anew could not go on once that is saved. */
  #awaitsText(): boolean {
    const current = this.#current;
    if (current === null || current.isDraft || !isEmpty(current.document)) return false;
    const object = this.#options.session.view.get(current.document.place.object);
    return object !== undefined && this.#options.staysEmpty(object);
  }

  /** Does not wait for more, because the page may be gone in a moment. */
  save(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const current = this.#current;
    const update = current?.document.takeUpdate() ?? null;
    if (current === null || update === null) return;
    const { session, engine } = this.#options;
    const { generation, phase, ownText, place } = current.document;
    const { object, field } = place;
    const [refused] = newlyKept(session, current);
    if (refused !== undefined) {
      // An input method still holds the field. What builds on refused text would be refused as well.
      keepText(session, current, ownText, refused.cause);
      return;
    }
    session.perform({
      operations: [...draftOperations(current), { op: 'text', object, field, generation, update }],
      texts: [ownText],
      phase: { object, field, phase },
      selectAfter: [object],
    });
    this.#phases.remember(current.document);
    saveMeasuredWidth(session, object, current.writing);
    if (!current.isDraft) return;
    current.isDraft = false;
    engine.setDraft(null);
    engine.select([object]);
    // The board may already have refused it.
    this.boardChanged(new Set([object]));
  }

  /**
   * What was typed on top of refused text would be refused as well. So the field shows what is saved
   * and goes on from there, while the own text is kept.
   */
  #startAgain(
    current: CurrentWriting,
    object: BoardObject,
    cause: StoredText['cause'],
    text = current.document.ownText,
  ): void {
    const { document, start, isWaiting } = current;
    this.#close();
    if (document.hasUnsent) keepText(this.#options.session, current, text, cause);
    this.begin({ ...start, object, isDraft: false, caret: 'end', isWaiting });
  }

  #loseObject(document: WritingDocument, cause: StoredText['cause']): void {
    const { ownText } = document;
    const wasWriting = this.isWriting;
    this.#close();
    if (!wasWriting) return;
    if (!isEmpty(document)) this.#options.session.keepText(ownText, cause);
    this.#options.interrupted();
  }

  #close(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const current = this.#current;
    if (current === null) return;
    this.#current = null;
    current.field.destroy();
    current.writing.end();
    clearTimeout(this.#calm);
    this.#options.session.markUnsent(false);
    this.#sizing.show(null);
    this.#announce();
  }

  #announce(): void {
    const object = this.isWriting ? this.object : null;
    this.#options.session.showPresence({ writing: object });
    this.#options.changed(object);
  }
}

/** Whoever has gone on to something else keeps the focus there. */
function putCaret(field: TextField, { keepsFocus, caret }: WritingStart): void {
  field[keepsFocus === true ? 'place' : 'focus'](caret);
}
