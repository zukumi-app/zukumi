import type { Id, Operation } from '@zukumi/model';
import { addChild, addSibling } from '../kinds/mindmap_node/mindmap-operations';
import { nextField } from '../kinds/next-field';
import { isEmpty, type CurrentWriting } from './current-writing';
import { noteAfter } from './next-note';
import type { FieldHost, WritingDeskOptions, WritingStart } from './writing-contract';
import type { WritingKey } from './writing-keys';
import { isEdgeKey } from './written-keys';

type NextKey = Extract<WritingKey, 'next_right' | 'next_below'>;

/** Where columns run from the right, the arrows lead to the other neighbour. */
const mirrored: ReadonlyMap<WritingKey, WritingKey> = new Map([
  ['left', 'right'],
  ['right', 'left'],
]);

/** What changes the open field. */
interface OpenField {
  readonly current: () => CurrentWriting | null;
  readonly begin: (start: WritingStart) => void;
  readonly end: () => void;
  readonly save: () => void;
}

/** Where a key leads out of the text: to another field, a new object or back to the canvas. */
export class WritingRoutes {
  readonly #options: Pick<WritingDeskOptions, 'engine' | 'session' | 'added'>;
  readonly #desk: OpenField;

  constructor(options: Pick<WritingDeskOptions, 'engine' | 'session' | 'added'>, desk: OpenField) {
    this.#options = options;
    this.#desk = desk;
  }

  /** Whether the key leads somewhere. Everything else belongs to the field or the page. */
  takes({ object, host }: WritingStart, key: WritingKey): boolean {
    if (this.#leadsAway(key)) return false;
    if (this.#goesOn(key)) return true;
    // Elsewhere on the page Tab leads to the next control.
    if (host !== undefined && isTab(key)) return false;
    // At the edge of everything else the caret just stays, and Enter begins a line.
    if (isEdgeKey(key) || (key === 'enter' && object.kind !== 'mindmap_node')) return false;
    this.#follow(key);
    return true;
  }

  /** The same without a field that could do something else with the key. */
  press(key: WritingKey): void {
    if (!this.#goesOn(key)) this.#follow(key);
  }

  /** On an empty board Tab leads from the note that lies ready to everything else on the page. */
  #leadsAway(key: WritingKey): boolean {
    const current = this.#desk.current();
    return isTab(key) && current?.start.isInvitation === true && isEmpty(current.document);
  }

  /** The key as if the first column stood on the left. */
  #alongColumns(object: Id, key: WritingKey): WritingKey {
    if (this.#options.engine.tableGrid(object)?.direction !== 'rtl') return key;
    return mirrored.get(key) ?? key;
  }

  /** Opens the next field of the same object. False if there is none that way. */
  #goesOn(key: WritingKey): boolean {
    const { session } = this.#options;
    const { object: id, field } = this.#desk.current()?.document.place ?? { object: '', field: '' };
    const object = session.view.get(id);
    if (object === undefined) return false;
    const onwards = this.#alongColumns(id, key);
    const next = nextField(object, field, onwards, () => crypto.randomUUID());
    if (next === null) return false;
    const host = this.#desk.current()?.start.host;
    this.#desk.end();
    session.perform({ operations: next.operations, selectBefore: [id], selectAfter: [id] });
    const target = session.view.get(id);
    if (target === undefined) return true;
    const caret = onwards === 'right' || onwards === 'down' ? 'start' : 'end';
    this.#desk.begin({
      object: target,
      field: next.field,
      isDraft: false,
      caret,
      ...(host !== undefined && { host }),
    });
    return true;
  }

  /** Leaves the field in the direction of the key. */
  #follow(key: WritingKey): void {
    const current = this.#desk.current();
    if (current === null) return;
    const { host } = current.start;
    if (host !== undefined) this.#leaveHost(current, host, key);
    else if (!this.#leadsOn(current, key)) this.#leave(current, key);
  }

  #leaveHost({ document }: CurrentWriting, host: FieldHost, key: WritingKey): void {
    const isLeft = isEmpty(document);
    this.#desk.end();
    if (!isLeft && isNext(key)) host.next();
    else host.left();
  }

  /** Goes on in another object. False if there is none for this kind and key. */
  #leadsOn(current: CurrentWriting, key: WritingKey): boolean {
    const { kind, id } = current.start.object;
    if (kind === 'mindmap_node' && (key === 'next_right' || key === 'enter')) {
      this.#nextTopic(current, key === 'enter' ? addSibling : addChild);
      return true;
    }
    if (!isNext(key)) return false;
    if (kind === 'note') {
      this.#nextNote(current, key === 'next_right' ? 'right' : 'below');
      return true;
    }
    if (kind !== 'shape' || current.isDraft) return false;
    this.#nextShape(id, key);
    return true;
  }

  /** Back to the canvas, and from there to its neighbours with Tab. */
  #leave({ start: { object }, isDraft: wasDraft }: CurrentWriting, key: WritingKey): void {
    const { engine } = this.#options;
    this.#desk.end();
    engine.focus();
    if (!wasDraft) engine.select([object.id]);
    if (key === 'next_right') engine.run({ type: 'focus_next' });
    if (key === 'previous') engine.run({ type: 'focus_previous' });
  }

  #nextShape(id: Id, key: NextKey): void {
    const { engine } = this.#options;
    this.#desk.end();
    engine.select([id]);
    engine.run({ type: 'follow', side: key === 'next_right' ? 'right' : 'bottom' });
  }

  /** A new note with the look of the last one. An empty note does not lead on. */
  #nextNote({ document }: CurrentWriting, direction: 'right' | 'below'): void {
    if (isEmpty(document)) return;
    const { engine, session } = this.#options;
    this.#desk.save();
    const from = session.view.get(document.place.object);
    if (from?.kind !== 'note') return;
    const object = crypto.randomUUID();
    const place = engine.nextNotePlace(from.id, direction);
    this.#goOnIn(object, from.id, [noteAfter(from, object, place, session.view)]);
  }

  /** Another topic beside or below. An empty one does not lead on. */
  #nextTopic({ document }: CurrentWriting, add: typeof addChild): void {
    if (isEmpty(document)) return;
    const { session } = this.#options;
    this.#desk.save();
    const from = session.view.get(document.place.object);
    if (from?.kind !== 'mindmap_node') return;
    const object = crypto.randomUUID();
    this.#goOnIn(object, from.id, add(from, object, session.view));
  }

  /** Closes the field, puts the new object on the board and opens the field in it. */
  #goOnIn(object: Id, from: Id, operations: readonly Operation[]): void {
    const { engine, session, added } = this.#options;
    this.#desk.end();
    session.perform({ operations, selectBefore: [from], selectAfter: [object] });
    added(operations);
    engine.select([object]);
    engine.camera.ensureVisible(object);
    const created = session.view.get(object);
    if (created !== undefined) {
      this.#desk.begin({ object: created, field: 'text', isDraft: false, caret: 'end' });
    }
  }
}

function isNext(key: WritingKey): key is NextKey {
  return key === 'next_right' || key === 'next_below';
}

function isTab(key: WritingKey): boolean {
  return key === 'next_right' || key === 'previous';
}
