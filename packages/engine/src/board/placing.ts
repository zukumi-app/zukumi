import {
  captionsOf,
  type Id,
  type ObjectOf,
  type Operation,
  type Point,
  type Rect,
} from '@zukumi/model';
import type { ObjectTemplate } from '../contract.ts';
import { centerOf, moved, rounded } from '../geometry.ts';
import { mainFieldOf } from '../kinds/main-field.ts';
import { areLaterPartsHere, later } from '../later/index.ts';
import type { Mark } from '../render/encode.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import type { Guide } from '../snapping/snap.ts';
import type { Acting } from './acting.ts';
import {
  createObject,
  layDownOperations,
  placeAround,
  startingSmall,
  startSizeOf,
  topOrder,
} from './commands.ts';
import type { LaterWork } from './load-later-work.ts';
import { guideMark } from './marks.ts';
import type { Pointing } from './pointing.ts';
import { connectorBelow, isStep } from './splitting.ts';

/** Stronger than a guide, because it says what happens next. */
const LANDING_LINE = 3;

/** What a click would create, where, and what it lines up with there. */
export interface Waiting {
  readonly template: ObjectTemplate;
  readonly at: Point;
  readonly guides: readonly Guide[];
}

/** Lays things down on the board, new ones as well, and opens their texts. */
export class Placing {
  readonly #acting: Acting;
  readonly #pointing: Pointing;

  constructor(acting: Acting, pointing: Pointing) {
    this.#acting = acting;
    this.#pointing = pointing;
  }

  /** What a click would create, around the pointer. An empty text would show nothing. */
  get waiting(): Waiting | null {
    const { template, hoverPoint, handHeld, roomHeld, gestures, viewport } = this.#acting;
    if (template === null || hoverPoint === null) return null;
    if (handHeld || roomHeld || gestures.isActive) return null;
    // Neither shows anything before the first move.
    if (template.kind === 'text' || template.kind === 'stroke') return null;
    return this.#waitingAt(viewport.camera.toBoard(hoverPoint), template);
  }

  #waitingAt(point: Point, template: ObjectTemplate): Waiting | null {
    const { approached, isSnappingOff, snapping } = this.#acting;
    const isConnector = template.kind === 'connector';
    // Its connection points already show where the connector would begin.
    if (isConnector && approached !== null) return null;
    if (isConnector || isSnappingOff) return { template, at: point, guides: [] };
    const { by, guides } = snapping.place(template, point);
    return { template, at: { x: point.x + by.x, y: point.y + by.y }, guides };
  }

  /** Lines in the columns of a kanban where the cards in the hand would come to lie. */
  get landingMarks(): Mark[] {
    const { hand, open, carriedBy } = this.#acting;
    const { held } = hand;
    if (held === null || held.copies || held.isPushed || !areLaterPartsHere()) return [];
    return later()
      .landingsOf(held.objects, carriedBy, open)
      .map(({ at, from, to }) => guideMark('y', at, [from, to], LANDING_LINE));
  }

  /** The connector that would take in what the person holds, or is about to place. */
  get splitting(): Id | null {
    const { hand, isSnappingOff } = this.#acting;
    if (hand.held !== null) return this.#splitByHeld();
    const { waiting } = this;
    if (waiting === null || isSnappingOff) return null;
    return this.#splitBy(waiting.template, waiting.at);
  }

  #splitByHeld(): Id | null {
    const { hand, open, keepsApart, carriedBy } = this.#acting;
    const { held } = hand;
    if (held === null || held.copies || held.isPushed || keepsApart) return null;
    const entry = open.get(onlyOne(held.objects) ?? '');
    // A connector would show others where a note is that only this person sees.
    if (entry === undefined || this.#staysHidden(entry)) return null;
    // What has connectors already is a step elsewhere.
    if (!isStep(entry.object.kind) || open.connectorsAt(held.objects).length > 0) return null;
    return connectorBelow(open, centerOf(moved(entry.rect, carriedBy)), entry.rect);
  }

  /** Dragged into place, a new note is as hidden as one placed with a click. */
  #staysHidden({ object }: SceneObject): boolean {
    const { previews, hidesNotes } = this.#acting;
    return object.kind === 'note' && object.id === previews.offered && hidesNotes;
  }

  #splitBy(template: ObjectTemplate, middle: Point): Id | null {
    const { hidesNotes, open } = this.#acting;
    if (!isStep(template.kind) || (template.kind === 'note' && hidesNotes)) return null;
    return connectorBelow(open, middle, startSizeOf(template));
  }

  /** Saves an object at its place, in a connector if one is to take it in. */
  #commitStep(
    connector: Id | null,
    { object, rect }: { readonly object: Id; readonly rect: Rect },
    operations: readonly Operation[],
    select: readonly Id[],
  ): void {
    const acting = this.#acting;
    const way = connector === null ? undefined : acting.open.get(connector)?.way;
    if (connector === null || way === undefined) {
      acting.commit(operations, select);
      return;
    }
    const middle = centerOf(rect);
    acting.withLaterWork(({ cutBy, splitOperations }) => {
      const step = { object, middle, cut: cutBy(way, middle, rect) };
      const newId = (): Id => acting.newId();
      const split = splitOperations(acting.open, connector, step, { newId });
      acting.commit([...operations, ...split.operations], select, split.texts);
    });
  }

  layDown(): void {
    const { hand, selection, carriedBy: by } = this.#acting;
    const inHand = hand.held;
    const held = selection.ids.filter((id) => inHand?.objects.has(id) === true);
    const isMoved = by.x !== 0 || by.y !== 0;
    if (inHand?.copies === true) {
      hand.release();
      if (isMoved && held.length > 0) this.#acting.emit({ type: 'duplicate', objects: held, by });
      return;
    }
    const { splitting } = this;
    const operations = isMoved ? this.#laidDown(held, by) : [];
    hand.release();
    if (operations.length > 0) this.#saveLaidDown(held, by, operations, splitting);
  }

  #saveLaidDown(
    held: readonly Id[],
    by: Point,
    operations: readonly Operation[],
    splitting: Id | null,
  ): void {
    const acting = this.#acting;
    const { ids } = acting.selection;
    const [only] = held;
    const rect = only === undefined ? null : acting.rectOf(only);
    // No frame stays behind that could hold something else now.
    if (held.length === acting.board.document.size) acting.save(operations, ids);
    else if (only === undefined || rect === null) acting.commit(operations, ids);
    else this.#commitStep(splitting, { object: only, rect: moved(rect, by) }, operations, ids);
  }

  #laidDown(held: readonly Id[], by: Point): Operation[] {
    const acting = this.#acting;
    const scene = acting.sceneFor(held);
    const operations = layDownOperations(scene, acting.board.document, held, by);
    // A note only this person sees may lie on a stack, but the stack does not count it.
    if (acting.areApart(held) || !areLaterPartsHere()) return operations;
    return later().withPlacesInHolders(operations, scene, held, by);
  }

  /** Cards that lose their kanban stay where they were seen. Before its code is there, nobody sees any. */
  outsideOf(
    gone: ReadonlySet<Id>,
    operations: readonly Operation[],
    scene: SceneView,
  ): Operation[] {
    return areLaterPartsHere()
      ? later().withPlacesOutside(operations, scene, gone)
      : [...operations];
  }

  place(template: ObjectTemplate, middle: Point): void {
    const { carriedBy: by, previews, keepsApart, hand } = this.#acting;
    const { splitting } = this;
    const offered = previews.withdraw();
    if (offered === null) {
      const below = keepsApart ? null : this.#splitBy(template, middle);
      this.create(template, placeAround(template, middle), { connector: below });
      return;
    }
    hand.release();
    const { object, from } = offered;
    const at = { x: from.x + by.x, y: from.y + by.y };
    this.create(template, at, { id: object, connector: splitting });
  }

  /** New objects are selected and take text at once. They can become a step in a connector. */
  create(
    template: ObjectTemplate,
    at: Point,
    {
      id = this.#acting.newId(),
      connector = null,
    }: { readonly id?: Id | undefined; readonly connector?: Id | null } = {},
  ): void {
    const acting = this.#acting;
    const corner = { x: rounded(at.x), y: rounded(at.y) };
    const scene = acting.sceneFor([], template.kind);
    const { object, operation } = createObject(template, id, corner, topOrder(scene));
    // The pen goes on with the next line.
    if (template.kind === 'stroke') {
      acting.commit([operation], []);
      return;
    }
    // Empty text is not worth saving. It is created with its first character.
    if (template.kind === 'text') acting.board.setDraft(object);
    else {
      const rect = { ...corner, ...startSizeOf(template) };
      const isApart = template.kind === 'note' && acting.hidesNotes;
      const mayBeHeld = !isApart && areLaterPartsHere();
      const created = mayBeHeld
        ? later().createdInHolder(operation, object, rect, scene)
        : operation;
      this.#commitStep(connector, { object: id, rect }, [created], [id]);
    }
    acting.putToolAway();
    acting.selection.set([id], 'pointer');
    this.write(id, 'end');
  }

  placeAtCenter(): void {
    const { template } = this.#acting;
    if (template !== null) this.#placeFree(startingSmall(template));
  }

  /** The same as dragging a note away, onto free space. */
  takeFrom(pad: Id): void {
    const template = this.#pointing.noteFrom(pad);
    if (template !== null) this.#placeFree(template);
  }

  #placeFree(template: ObjectTemplate): void {
    const { board, selection } = this.#acting;
    this.create(template, board.freePlace(startSizeOf(template), template.kind));
    const [created] = selection.ids;
    if (created !== undefined) board.reveal(created);
  }

  write(id: Id, caret: 'end' | Point): void {
    const { scene, isReadOnly, selection } = this.#acting;
    const entry = scene.get(id);
    if (entry === undefined || isReadOnly) return;
    const { object } = entry;
    if (object.kind === 'stack' && object.props.fan === 'closed') {
      const [top] = scene.notesIn(id);
      if (top === undefined) return;
      selection.set([top.id], 'pointer');
      this.write(top.id, caret);
    } else if (object.kind === 'pad') this.takeFrom(id);
    else if (object.kind === 'connector') this.#writeOn(object, entry, caret);
    else this.#writeIn(entry, caret);
  }

  #writeIn(entry: SceneObject, caret: 'end' | Point): void {
    const { scene, viewport, board } = this.#acting;
    const { object } = entry;
    const point = caret === 'end' ? null : viewport.camera.toBoard(caret);
    const field = (point === null ? null : scene.fieldAt(entry, point)) ?? mainFieldOf(object);
    if (field === null) return;
    const written = point === null ? null : scene.writtenAt(entry, point);
    const draft = object.id === board.draft;
    this.#acting.emit({ type: 'write', object, field, draft, caret: written ?? caret });
  }

  /** Whoever points at the line itself wants to write something new there. */
  #writeOn(connector: ObjectOf<'connector'>, entry: SceneObject, caret: 'end' | Point): void {
    const { viewport, scene, chosenCaption } = this.#acting;
    const point = caret === 'end' ? null : viewport.camera.toBoard(caret);
    const [first] = captionsOf(connector);
    const field =
      point === null ? (chosenCaption ?? first?.field ?? null) : scene.fieldAt(entry, point);
    if (field !== null) {
      this.#acting.emit({ type: 'write', object: connector, field, draft: false, caret });
      return;
    }
    this.addCaption(connector, ({ shareNear }) => (point === null ? 0.5 : shareNear(entry, point)));
  }

  addCaption(connector: ObjectOf<'connector'>, shareOf: (work: LaterWork) => number): void {
    const acting = this.#acting;
    acting.withLaterWork((work) => {
      const added = work.withCaption(connector, shareOf(work), acting.newId());
      if (added === null) return;
      acting.chosenPart = { object: connector.id, caption: added.field };
      acting.emit({ type: 'write', ...added, draft: true, caret: 'end' });
    });
  }

  /** Selects a new object that is part of others, and opens it. */
  goOnWith(object: Id): void {
    const { selection, board } = this.#acting;
    selection.set([object], 'pointer');
    board.reveal(object);
    this.write(object, 'end');
  }
}

function onlyOne([only, second]: Iterable<Id>): Id | undefined {
  return second === undefined ? only : undefined;
}
