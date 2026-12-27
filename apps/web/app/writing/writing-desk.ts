import type { Engine, WritingSession } from '@zukumi/engine';
import {
  captionProperty,
  holderAt,
  labelsOf,
  limits,
  newObject,
  objectSize,
  orderBetween,
  plainText,
  placeOfCaption,
  textOf,
  withoutCaption,
  type BoardObject,
  type Id,
  type NoteProps,
  type ObjectOf,
  type Operation,
  type OwnText,
  type Point,
  type RichText,
} from '@zukumi/model';
import { checkedUpdate } from '@zukumi/model/text';
import { highestOrder } from '../connection/adoption';
import type { BoardSession } from '../connection/board-session';
import type { StoredText } from '../connection/queue-storage';
import { addChild, addSibling } from '../kinds/mindmap_node/mindmap-operations';
import { nextField } from '../kinds/next-field';
import type { StartedText } from './start-field';
import type { BarWish, Caret, openTextField, TextField, TextFormat } from './text-field';
import type { TextCommand } from './text-commands';
import { WritingDocument, type WritingPlace } from './writing-document';
import { isEdgeKey, type WritingKey } from './writing-keys';

export interface WritingDeskOptions {
  readonly engine: Engine;
  readonly session: BoardSession;
  readonly parent: HTMLElement;
  readonly openField: typeof openTextField;
  labelFor(object: BoardObject): string;
  /** The person may no longer write in it. */
  isFixed(object: BoardObject): boolean;
  /** Without a text the object stays empty, because others could read along during a round. */
  staysEmpty(object: BoardObject): boolean;
  /** The object being written in, `null` if there is none or the field only waits. */
  changed(object: Id | null): void;
  /** What the bar for text shows, `null` while nobody writes. */
  formatted(format: TextFormat | null): void;
  /** The person has asked for something in the bar with a key. */
  asked(wish: BarWish): void;
  /** Items of a check list are done or open now, which screen readers want to hear about. */
  checked(isDone: boolean): void;
  /** Writing has ended without the person wanting it. */
  interrupted(): void;
  /** Another note has been added to go on with. */
  readonly added: (operations: readonly Operation[]) => void;
}

export interface CheckedItem {
  readonly object: Id;
  readonly field: string;
  readonly paragraph: number;
  /** The new state. */
  readonly checked: boolean;
}

export interface WritingStart {
  readonly object: BoardObject;
  readonly field: string;
  /** The object, or its place for this text, is not on the board yet. It gets there with the first character. */
  readonly isDraft: boolean;
  readonly caret: Caret;
  /** Only listens for the first character. */
  readonly isWaiting?: boolean;
  /** The note that lies ready on an empty board. It stays there when the person looks elsewhere. */
  readonly isInvitation?: boolean;
  /** Leaves the focus where it is, because the person has gone on to something else. */
  readonly keepsFocus?: boolean;
  /** Takes the field instead of the canvas. */
  readonly host?: WritingHost;
}

/** A place in the page for the field, away from the canvas. */
export interface WritingHost {
  readonly element: HTMLElement;
  /** The person wants to go on with another note. */
  next(): void;
  /** The person has finished. Nobody is told when writing ends for another reason. */
  left(): void;
}

interface Current {
  readonly start: WritingStart;
  readonly document: WritingDocument;
  readonly writing: WritingSession;
  readonly field: TextField;
  isDraft: boolean;
  isWaiting: boolean;
  /** What the text said before, empty if it has come with this field. */
  readonly before: RichText;
  /** Its place in an object of the board has come with the first character. */
  readonly isNewPlace: boolean;
  /** News from the board that an input method has kept out. */
  hasNews: boolean;
  /** Kept texts of this field from before it was opened. */
  readonly keptBefore: ReadonlySet<Id>;
}

const pause = 300;
/** Longer than between two keys, so that the header does not say "saved" for a moment after each. */
const untilCalm = 1_000;

/** Opens and closes the writing field, saves what is typed and leads on to the next note. */
export class WritingDesk {
  readonly #options: WritingDeskOptions;
  readonly #phases = new Map<Id, WritingDocument>();
  #current: Current | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #calm: ReturnType<typeof setTimeout> | undefined;

  constructor(options: WritingDeskOptions) {
    this.#options = options;
  }

  /** The object with an open field, also if the field only waits. */
  get object(): Id | null {
    return this.#current?.start.object.id ?? null;
  }

  get isWriting(): boolean {
    return this.#current !== null && !this.#current.isWaiting;
  }

  begin(start: WritingStart): void {
    this.end();
    const { engine, session, parent, openField, labelFor } = this.#options;
    const { object, field, isDraft, caret, isWaiting = false, host } = start;
    const known = session.view.get(object.id);
    const text = textOf(isDraft ? object : (known ?? object), field);
    // Pictures and strokes have no text.
    if (text === undefined) return;
    if (isDraft) engine.setDraft(object);
    const document = new WritingDocument(
      { object: object.id, field },
      text,
      crypto.randomUUID(),
      () => {
        this.#saveSoon();
      },
    );
    // With the field elsewhere the canvas goes on drawing the text.
    const waits = isWaiting || host !== undefined;
    const writing = engine.beginWriting(object.id, field, { waits });
    const opened = openField({
      parent: host?.element ?? parent,
      isInFlow: host !== undefined,
      document,
      writing,
      label: labelFor(object),
      isWaiting,
      onStart: () => {
        if (this.#current === null) return;
        this.#current.isWaiting = false;
        writing.start();
        this.#announce();
      },
      onKey: (key) => {
        if (this.#leadsAway(key)) return false;
        if (this.#goesOn(key)) return true;
        // Elsewhere on the page Tab leads to the next control.
        if (host !== undefined && (key === 'next_right' || key === 'previous')) return false;
        // At the edge of everything else the caret just stays, and Enter begins a line.
        if (isEdgeKey(key) || (key === 'enter' && object.kind !== 'mindmap_node')) return false;
        this.#follow(key);
        return true;
      },
      onFormat: (format) => {
        // Beside a field elsewhere on the page the bar would stand far away from it.
        if (this.isWriting && host === undefined) this.#options.formatted(format);
      },
      onChecked: (isDone) => {
        this.#options.checked(isDone);
      },
      onAsk: (wish) => {
        this.#options.asked(wish);
      },
      onComposed: () => {
        if (this.#current?.hasNews === true) this.boardChanged(new Set([object.id]));
      },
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
      keptBefore: new Set(this.#keptTexts(document.place).map(({ id }) => id)),
    };
    if (start.keepsFocus === true) opened.place(caret);
    else opened.focus(caret);
    this.#announce();
  }

  /** Saves what is left and closes the field. An empty text does not stay on the board. */
  end(): void {
    const current = this.#current;
    if (current === null) return;
    this.#save();
    const { object, field } = current.document.place;
    const hasNoText = isEmpty(current.document);
    this.#close();
    if (current.isDraft) {
      if (current.start.isInvitation !== true) this.#options.engine.setDraft(null);
    } else if (hasNoText && current.start.object.kind === 'text' && field === 'text') {
      this.#options.session.perform({
        operations: [{ op: 'delete', object, onlyIfBlank: true }],
      });
    } else if (hasNoText) this.#removePlace(current);
  }

  /** On a connector, an empty text would only be in the way of others. */
  #removePlace({ document, before, isNewPlace }: Current): void {
    const { session } = this.#options;
    const { object, field } = document.place;
    const connector = session.view.get(object);
    if (connector?.kind !== 'connector') return;
    const props = withoutCaption(connector.props, field);
    if (Object.keys(props).length === 0) return;
    const operations: Operation[] = [{ op: 'set', object, props }];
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
    const { document } = current;
    const { object, field } = document.place;
    const target = this.#options.session.view.get(object);
    const text = target === undefined ? undefined : textOf(target, field);
    const [kept] = this.#newlyKept(current);
    if (target === undefined || text === undefined) {
      this.#loseObject(document, kept?.cause ?? 'deleted');
    } else if (this.#options.isFixed(target)) {
      this.interrupt();
    } else if (kept !== undefined || text.generation !== document.generation) {
      this.#startAgain(current, target, kept?.cause ?? 'text_replaced');
    } else {
      const unsent = document.hasUnsent ? document.ownText : null;
      const isReplaced = document.receive(text);
      if (isReplaced && unsent !== null) {
        this.#startAgain(current, target, 'text_replaced', unsent);
      }
    }
  }

  /** What others have changed about the object shows before it has its new text. */
  #showDraft({ start: { object: draft, field } }: Current): void {
    const object = this.#options.session.view.get(draft.id);
    if (object?.kind !== 'connector' || draft.kind !== 'connector') return;
    const property = captionProperty(field);
    const place = placeOfCaption(draft.props, field);
    if (property === null || place === null) return;
    const props = { ...object.props, [property]: place };
    this.#options.engine.setDraft({ ...object, props });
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

  #beginLike({ props: before }: ObjectOf<'note'>, place: Point): void {
    const { engine, session } = this.#options;
    const order = orderBetween(highestOrder(session.view), null);
    const props = { ...place, ...lookOf(before), order };
    const object = newObject(
      { op: 'create', object: crypto.randomUUID(), kind: 'note', props },
      null,
      0,
    );
    if (object === null) return;
    this.begin({ object, field: 'text', isDraft: true, caret: 'end' });
    engine.camera.ensureVisible(object.id);
  }

  /** Takes back or repeats all that was typed without leaving the field. */
  revertPhase(phase: Id, direction: 'undo' | 'redo'): void {
    const document = this.#phases.get(phase);
    const { session, engine } = this.#options;
    if (document === undefined) return;
    const { object, field } = document.place;
    const target = session.view.get(object);
    const text = target === undefined ? undefined : textOf(target, field);
    if (text === undefined) return;
    document.receive(text);
    const update = document.revert(direction);
    if (update !== null) {
      const { generation, content, ownText } = document;
      session.applyText([{ op: 'text', object, field, generation, update }], [ownText]);
      const writing = engine.beginWriting(object, field);
      writing.setContent(content);
      this.#saveWidth(object, writing);
      writing.end();
    }
    engine.select([object]);
    engine.camera.ensureVisible(object);
  }

  /** Goes on with what was typed before the field was there. */
  adopt({ text, anchor, head, held }: StartedText): void {
    if (anchor === text.length && head === text.length) this.#current?.field.type(text);
    else this.#current?.field.write(text, { anchor, head });
    for (const step of held) {
      if (step.type === 'key') this.#current?.field.press(step.event);
      else this.#current?.field.type(step.text);
    }
  }

  /** Ticks an item of a check list on the board, or opens it again. A step of its own for undo. */
  check({ object, field, paragraph, checked }: CheckedItem): void {
    const { session } = this.#options;
    const target = session.view.get(object);
    const text = target === undefined ? undefined : textOf(target, field);
    if (target === undefined || text === undefined || target.props.locked) return;
    // Someone may have changed the lines since the person has pressed.
    if (text.content.content[paragraph]?.attrs?.list !== 'check') return;
    const phase = crypto.randomUUID();
    const document = new WritingDocument({ object, field }, text, phase, () => undefined);
    document.change(checkedUpdate(text, paragraph, checked));
    const update = document.takeUpdate();
    if (update === null) return;
    session.perform({
      operations: [{ op: 'text', object, field, generation: text.generation, update }],
      texts: [document.ownText],
      phase: { object, field, phase },
      selectBefore: [object],
      selectAfter: [object],
    });
    this.#remember(document);
    this.#options.checked(checked);
  }

  /** Changes the marked text, or what the next character will look like. */
  run(command: TextCommand): void {
    this.#current?.field.run(command);
  }

  /** The same as the key, for people without one. */
  press(key: WritingKey): void {
    if (!this.#goesOn(key)) this.#follow(key);
  }

  /** Does not wait for more, because the page may be gone in a moment. */
  save(): void {
    this.#save();
  }

  stop(): void {
    this.end();
    this.#phases.clear();
  }

  /** On an empty board Tab leads from the note that lies ready to everything else on the page. */
  #leadsAway(key: WritingKey): boolean {
    const current = this.#current;
    const isTab = key === 'next_right' || key === 'previous';
    return isTab && current?.start.isInvitation === true && isEmpty(current.document);
  }

  /** Opens the next field of the same object. False if there is none that way. */
  #goesOn(key: WritingKey): boolean {
    const { session } = this.#options;
    const { object: id, field } = this.#current?.document.place ?? { object: '', field: '' };
    const object = session.view.get(id);
    if (object === undefined) return false;
    const next = nextField(object, field, key, () => crypto.randomUUID());
    if (next === null) return false;
    const host = this.#current?.start.host;
    this.end();
    session.perform({ operations: next.operations, selectBefore: [id], selectAfter: [id] });
    const target = session.view.get(id);
    if (target === undefined) return true;
    const caret = key === 'right' || key === 'down' ? 'start' : 'end';
    this.begin({
      object: target,
      field: next.field,
      isDraft: false,
      caret,
      ...(host !== undefined && { host }),
    });
    return true;
  }

  #follow(key: WritingKey): void {
    const current = this.#current;
    if (current === null) return;
    const { engine } = this.#options;
    const { host } = current.start;
    if (host !== undefined) {
      const isLeft = isEmpty(current.document);
      this.end();
      if (!isLeft && (key === 'next_right' || key === 'next_below')) host.next();
      else host.left();
      return;
    }
    const { kind, id } = current.start.object;
    if (kind === 'mindmap_node' && (key === 'next_right' || key === 'enter')) {
      this.#nextTopic(current, key === 'enter' ? addSibling : addChild);
      return;
    }
    const isNext = key === 'next_right' || key === 'next_below';
    if (isNext && kind === 'note') {
      this.#nextNote(current, key === 'next_right' ? 'right' : 'below');
      return;
    }
    if (isNext && kind === 'shape' && !current.isDraft) {
      this.end();
      engine.select([id]);
      engine.run({ type: 'follow', side: key === 'next_right' ? 'right' : 'bottom' });
      return;
    }
    const wasDraft = current.isDraft;
    this.end();
    engine.focus();
    if (!wasDraft) engine.select([id]);
    if (key === 'next_right') engine.run({ type: 'focus_next' });
    if (key === 'previous') engine.run({ type: 'focus_previous' });
  }

  /** A new note with the look of the last one. An empty note does not lead on. */
  #nextNote({ document }: Current, direction: 'right' | 'below'): void {
    if (isEmpty(document)) return;
    const { engine, session, added } = this.#options;
    this.#save();
    const from = session.view.get(document.place.object);
    if (from?.kind !== 'note') return;
    const object = crypto.randomUUID();
    const place = engine.nextNotePlace(from.id, direction);
    const { width, height } = objectSize(from);
    const box = { ...place, width, height: height === 'content' ? width : height };
    const props = {
      ...place,
      ...lookOf(from.props),
      order: orderBetween(highestOrder(session.view), null),
      parent: holderAt(box, new Set([object]), session.view),
    };
    this.end();
    const operations: Operation[] = [{ op: 'create', object, kind: 'note', props }];
    session.perform({ operations, selectBefore: [from.id], selectAfter: [object] });
    added(operations);
    engine.select([object]);
    engine.camera.ensureVisible(object);
    const created = session.view.get(object);
    if (created !== undefined) {
      this.begin({ object: created, field: 'text', isDraft: false, caret: 'end' });
    }
  }

  /** Another topic beside or below. An empty one does not lead on. */
  #nextTopic({ document }: Current, add: typeof addChild): void {
    if (isEmpty(document)) return;
    const { engine, session, added } = this.#options;
    this.#save();
    const from = session.view.get(document.place.object);
    if (from?.kind !== 'mindmap_node') return;
    const object = crypto.randomUUID();
    const operations = add(from, object, session.view);
    this.end();
    session.perform({ operations, selectBefore: [from.id], selectAfter: [object] });
    added(operations);
    engine.select([object]);
    engine.camera.ensureVisible(object);
    const created = session.view.get(object);
    if (created !== undefined) {
      this.begin({ object: created, field: 'text', isDraft: false, caret: 'end' });
    }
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
      if (!this.#awaitsText()) this.#save();
    }, wait);
  }

  /** Whoever deletes everything to write it anew could not go on once that is saved. */
  #awaitsText(): boolean {
    const current = this.#current;
    if (current === null || current.isDraft || !isEmpty(current.document)) return false;
    const object = this.#options.session.view.get(current.document.place.object);
    return object !== undefined && this.#options.staysEmpty(object);
  }

  #save(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const current = this.#current;
    const update = current?.document.takeUpdate() ?? null;
    if (current === null || update === null) return;
    const { document, start } = current;
    const { object, field } = document.place;
    const { generation, phase, ownText } = document;
    const [refused] = this.#newlyKept(current);
    if (refused !== undefined) {
      // An input method still holds the field. What builds on refused text would be refused as well.
      this.#keep(current, ownText, refused.cause);
      return;
    }
    this.#options.session.perform({
      operations: [...this.#creation(current), { op: 'text', object, field, generation, update }],
      texts: [ownText],
      phase: { object, field, phase },
      selectAfter: [object],
    });
    this.#remember(document);
    this.#saveWidth(object, current.writing);
    if (!current.isDraft) return;
    current.isDraft = false;
    this.#options.engine.setDraft(null);
    this.#options.engine.select([start.object.id]);
    // The board may already have refused it.
    this.boardChanged(new Set([object]));
  }

  #creation({ isDraft, isNewPlace, start: { object, field } }: Current): Operation[] {
    if (!isDraft) return [];
    if (isNewPlace && object.kind === 'connector') {
      const property = captionProperty(field);
      const place = placeOfCaption(object.props, field);
      return property === null || place === null
        ? []
        : [{ op: 'set', object: object.id, props: { [property]: place } }];
    }
    const { author: _author, ...props } = { author: null, ...object.props };
    // Kind and properties come from the same object.
    return [{ op: 'create', object: object.id, kind: object.kind, props } as Operation];
  }

  /**
   * Free text grows with its content, so everyone needs the width measured here. It follows from the
   * text, therefore it is no step of its own for undo.
   */
  #saveWidth(id: Id, writing: WritingSession): void {
    const object = this.#options.session.view.get(id);
    const isGrowing =
      object?.kind === 'mindmap_node' ||
      (object?.kind === 'text' && object.props.sizing === 'auto');
    if (!isGrowing) return;
    const width = writing.frame.measuredWidth;
    if (width === object.props.width) return;
    this.#options.session.applyText([{ op: 'set', object: id, props: { width } }], []);
  }

  /** What has been refused in this field since it was opened is part of the text by now. */
  #keep(current: Current, text: OwnText, cause: StoredText['cause']): void {
    if (isEmpty(text)) return;
    const { session } = this.#options;
    const refused = this.#newlyKept(current).filter(({ basis }) => basis === text.basis);
    session.keepText(text, cause);
    for (const { id } of refused) session.forgetText(id);
  }

  #newlyKept({ document, keptBefore }: Current): readonly StoredText[] {
    return this.#keptTexts(document.place).filter(({ id }) => !keptBefore.has(id));
  }

  #keptTexts({ object, field }: WritingPlace): readonly StoredText[] {
    return this.#options.session.state.keptTexts.filter(
      (kept) => kept.object === object && kept.field === field,
    );
  }

  /**
   * What was typed on top of refused text would be refused as well. So the field shows what is saved
   * and goes on from there, while the own text is kept.
   */
  #startAgain(
    current: Current,
    object: BoardObject,
    cause: StoredText['cause'],
    text = current.document.ownText,
  ): void {
    const { document, start, isWaiting } = current;
    this.#close();
    if (document.hasUnsent) this.#keep(current, text, cause);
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
    this.#options.formatted(null);
    this.#announce();
  }

  #remember(document: WritingDocument): void {
    this.#phases.set(document.phase, document);
    const [oldest] = this.#phases.keys();
    if (this.#phases.size > limits.historySteps && oldest !== undefined)
      this.#phases.delete(oldest);
  }

  #announce(): void {
    const object = this.isWriting ? this.object : null;
    this.#options.session.showPresence({ writing: object });
    this.#options.changed(object);
  }
}

/** What the next note has in common with the one before. */
function lookOf(props: NoteProps): Pick<NoteProps, 'format' | 'scale' | 'color'> {
  const { format, scale, color } = props;
  const labels = labelsOf(props).map(({ id, value }) => [`labels/${id}`, value] as const);
  return { format, scale, color, ...Object.fromEntries(labels) };
}

function isEmpty({ content }: Pick<OwnText, 'content'>): boolean {
  return plainText(content).trim() === '';
}
