import {
  changedObject,
  orderBetween,
  placeOfCaption,
  type ConnectorEnd,
  type Id,
  type ObjectOf,
  type Point,
  type Side,
} from '@zukumi/model';
import { centerOf, rounded } from '../geometry.ts';
import { later } from '../later/index.ts';
import type { ConnectorEndGrip, ConnectorStart, Effect, LineGrip } from '../tools/tool.ts';
import type { Acting } from './acting.ts';
import { createObject, topOrder } from './commands.ts';
import { loosenOperations, reverseOperations } from './connector-ends.ts';
import { isLined } from './lined.ts';
import { connectorBetween, type ConnectorTemplate, endAt, endBelow, endFrom } from './linking.ts';
import { keptPoints, pointLed, wayThrough } from './line-points.ts';
import type { Placing } from './placing.ts';
import type { Change } from './previews.ts';
import { cursorFor } from './pointing.ts';
import type { SceneObject } from '../scene/scene-object.ts';

const ORIGIN: Point = { x: 0, y: 0 };

type EffectOf<Type extends Effect['type']> = Extract<Effect, { type: Type }>;

function changedBy(changes: Partial<ObjectOf<'connector'>['props']>): Change {
  return (before) => (before.kind === 'connector' ? changedObject(before, changes) : before);
}

/** How close to its course without a point somebody has to come to take the point away. CSS pixels. */
const NEEDLESS_REACH = 6;

/** Leads connectors from one object to another, and changes the lines within an object. */
export class Joining {
  readonly #acting: Acting;
  readonly #placing: Placing;
  #connection: { readonly template: ConnectorTemplate; readonly from: Id | null } | null = null;

  constructor(acting: Acting, placing: Placing) {
    this.#acting = acting;
    this.#placing = placing;
  }

  get #zoom(): number {
    return this.#acting.viewport.camera.view.zoom;
  }

  /** What an end that somebody leads right now is at: an object, and a place if one is chosen. */
  get docking(): { readonly object: Id; readonly at: Point | null } | null {
    const { gestures, led } = this.#acting;
    if (gestures.name !== 'connect' || led === null) return null;
    const { object, anchor, x, y } = led;
    return object === null ? null : { object, at: anchor === null ? null : { x, y } };
  }

  connect(
    from: ConnectorStart,
    to: Point,
    { isExact, isInSteps } = { isExact: false, isInSteps: false },
  ): void {
    const start = this.#startOf(from, isExact);
    if (start === null) return;
    const zoom = this.#zoom;
    this.#show(start, endFrom(this.#acting.open, to, start, { zoom, isExact, isInSteps }));
  }

  #startOf(from: ConnectorStart, isExact: boolean): ConnectorEnd | null {
    const { open } = this.#acting;
    if ('point' in from) return endBelow(open, from.point, null, { zoom: this.#zoom, isExact });
    const entry = open.get(from.object);
    return entry === undefined ? null : endAt(entry, from.side);
  }

  #show(start: ConnectorEnd, end: ConnectorEnd): void {
    const { board, open, previews, scene } = this.#acting;
    const template = connectorBetween(board.settings.templates.connector, start, end, open);
    this.#connection = { template, from: start.object };
    this.#acting.led = end;
    previews.draw(template, ORIGIN);
    // A preview shows the way it will have.
    scene.route(Infinity);
  }

  cancel(): void {
    this.#connection = null;
    this.#acting.previews.withdraw();
  }

  /** Ends a connector at an object that a person has reached with the keyboard. Returns whether it could. */
  finishAt(target: Id): boolean {
    const { open, viewport } = this.#acting;
    const connection = this.#connection;
    const entry = open.get(target);
    if (connection === null || entry === undefined || target === connection.from) return false;
    this.#show(connection.template.props.start, endAt(entry, null));
    this.finish(viewport.camera.toScreen(centerOf(entry.rect)));
    return true;
  }

  finish(at: Point): void {
    const acting = this.#acting;
    const connection = this.#connection;
    const id = acting.previews.withdraw()?.object;
    this.#connection = null;
    // The right may have gone while the code for it was on its way.
    if (connection === null || id === undefined || acting.isReadOnly) return;
    const { template, from } = connection;
    const { operation } = createObject(template, id, ORIGIN, topOrder(acting.open));
    acting.putToolAway();
    const isOpen = template.props.end.object === null && from !== null;
    if (isOpen && operation.kind === 'connector') {
      acting.emit({ type: 'offer_target', at, from, connector: operation });
      return;
    }
    acting.commit([operation], [id]);
    acting.selection.set([id], 'pointer');
  }

  reconnect({ object: id, end, to, isExact, isInSteps }: EffectOf<'reconnect'>): void {
    const { scene, open, previews } = this.#acting;
    const connector = scene.get(id)?.object;
    if (connector?.kind !== 'connector') return;
    const { props } = connector;
    const fixed = end === 'start' ? props.end : props.start;
    const next = endFrom(open, to, fixed, { zoom: this.#zoom, isExact, isInSteps });
    this.#acting.led = next;
    this.#acting.chosenPart = { object: id, end };
    const [first, last] = end === 'start' ? [next, props.end] : [props.start, next];
    const linked = connectorBetween({ kind: 'connector', props }, first, last, open);
    const contact = linked.props[end];
    const place = { ...contact, x: rounded(contact.x), y: rounded(contact.y) };
    const ends = end === 'start' ? { start: place } : { end: place };
    // As they were before, because the preview has moved them already.
    const before = this.#acting.board.document.get(id);
    const kept = before?.kind === 'connector' ? keptPoints(before, ends, scene) : {};
    previews.change(id, changedBy({ ...ends, ...kept }));
    scene.route(Infinity);
  }

  leadLine({ object: id, grip, from, to }: EffectOf<'lead_line'>): void {
    const { board, scene, previews } = this.#acting;
    // As it was before, because the preview runs elsewhere already.
    const connector = board.document.get(id);
    if (connector?.kind !== 'connector') return;
    const by = { x: to.x - from.x, y: to.y - from.y };
    const next = pointLed(connector, { grip, by, reach: NEEDLESS_REACH / this.#zoom }, scene);
    if (next === null) return;
    this.#acting.chosenPart = next.point === null ? null : { object: id, point: next.point };
    previews.change(id, changedBy(next.way));
    scene.route(Infinity);
  }

  removePoint(id: Id, point: number): void {
    this.#changePoints(id, (places) => places.toSpliced(point, 1));
    this.#acting.chosenPart = null;
  }

  nudgePoint(id: Id, point: number, by: Point): void {
    this.#changePoints(id, (places) =>
      places.map(({ x, y }, index) => (index === point ? { x: x + by.x, y: y + by.y } : { x, y })),
    );
  }

  #changePoints(id: Id, change: (places: readonly Point[]) => readonly Point[]): void {
    const acting = this.#acting;
    const { scene } = acting;
    const connector = scene.get(id)?.object;
    const line = connector === undefined ? null : scene.lineGripsOf(connector);
    if (acting.isReadOnly || connector?.kind !== 'connector' || line === null) return;
    const props = wayThrough(connector, change(line.points), scene);
    acting.commit([{ op: 'set', object: id, props }], [id]);
  }

  loosen(id: Id, end: ConnectorEndGrip): void {
    const entry = this.#acting.scene.get(id);
    if (entry === undefined) return;
    this.loosenAll([entry], end);
  }

  /** Without a chosen end, both of them. */
  loosenAll(connectors: readonly SceneObject[], end: ConnectorEndGrip | null): void {
    const acting = this.#acting;
    if (acting.isReadOnly) return;
    const names = end === null ? undefined : [end];
    acting.commitSome(loosenOperations(connectors, acting.scene, names));
  }

  reverse(connectors: readonly SceneObject[]): void {
    const acting = this.#acting;
    if (!acting.isReadOnly) acting.commitSome(reverseOperations(connectors));
  }

  moveCaption({ object: id, field, from, to, isExact }: EffectOf<'move_caption'>): void {
    const { scene, board, previews, laterWork } = this.#acting;
    const entry = scene.get(id);
    // As it was before, because the preview has moved it already.
    const before = board.document.get(id);
    const start = before?.kind === 'connector' ? placeOfCaption(before.props, field) : null;
    if (entry === undefined || start === null) return;
    const caption = scene.captionsOf(entry).find((each) => each.field === field);
    if (caption === undefined) return;
    const by = { x: to.x - from.x, y: to.y - from.y };
    const drag = { start, by, isExact, zoom: this.#zoom };
    const change = laterWork.ready?.captionDragged(entry, caption, drag);
    if (change === undefined) return;
    previews.change(id, (each) => (each.kind === 'connector' ? changedObject(each, change) : each));
    scene.route(Infinity);
  }

  /** What lies in lanes moves along at once. Nothing moves if something protected had to. */
  rearrange({ object: id, grip, from, to }: EffectOf<'rearrange'>): void {
    const { openDocument, scene, previews, root } = this.#acting;
    // As it was before, because the preview has changed already.
    const object = openDocument.get(id);
    const entry = scene.get(id);
    if (!isLined(object) || entry === undefined) return;
    this.#acting.lineBelow = { object: id, grip };
    const by = { x: to.x - from.x, y: to.y - from.y };
    const { lineDragged, withMoved } = later().lineGrips;
    const change = lineDragged(object, grip, by, scene.surroundingsOf(entry));
    const heightOf = (each: Id): number | undefined => this.#acting.heightOf(each);
    const changes = withMoved(object, change, openDocument, heightOf);
    const isPossible = [...changes.keys()].every((each) => {
      const moved = openDocument.get(each);
      return moved === undefined || !scene.isProtected(moved);
    });
    previews.changeAll(isPossible ? changes : new Map());
    root.style.cursor = isPossible ? cursorFor(grip, scene.get(id)) : 'not-allowed';
  }

  fitLine(id: Id, grip: LineGrip): void {
    const { scene, previews } = this.#acting;
    const object = scene.get(id)?.object;
    if (!isLined(object)) return;
    const change = later().lineGrips.lineFitted(object, grip, scene);
    previews.changeAll(new Map([[id, change]]));
    this.#acting.saveReshaped();
  }

  /** Kinds that cannot simply be repeated let the person choose what comes next. */
  follow(from: Id, side: Side): void {
    const acting = this.#acting;
    const { open, board } = acting;
    const entry = open.get(from);
    if (entry === undefined || acting.isReadOnly) return;
    // The next note would be hidden, and a connector shows where it is.
    if (entry.object.kind === 'note' && acting.hidesNotes) return;
    const order = topOrder(open);
    acting.withLaterWork(({ followingObject, middleOfFollowing }) => {
      const following = followingObject(open, entry, side, {
        template: board.settings.templates.connector,
        newId: () => acting.newId(),
        orders: [order, orderBetween(order, null)],
      });
      if (following === null) {
        const middle = middleOfFollowing(open, entry, side);
        this.connect({ object: from, side }, middle);
        this.finish(acting.viewport.camera.toScreen(middle));
        return;
      }
      acting.commit(following.operations, [following.object]);
      this.#placing.goOnWith(following.object);
    });
  }

  insertStep(): void {
    const acting = this.#acting;
    const { onlySelected } = acting;
    const { settings } = acting.board;
    if (settings.readOnly || onlySelected === null) return;
    const input = {
      scene: acting.open,
      document: acting.openDocument,
      hidesNotes: acting.hidesNotes,
      template: settings.templates.shape,
      isFixed: settings.isFixed ?? (() => false),
      newId: () => acting.newId(),
    };
    acting.withLaterWork(({ insertStep }) => {
      const step = insertStep(onlySelected, input);
      if (step === null) return;
      acting.commit(step.operations, [step.object], step.texts);
      this.#placing.goOnWith(step.object);
    });
  }

  nudgeEnd(connector: SceneObject, end: ConnectorEndGrip, by: Point): void {
    const { id } = connector.object;
    this.#acting.withLaterWork(({ endMovedBy }) => {
      const next = endMovedBy(connector, end, by, this.#acting.open);
      if (next === null) return;
      const props = { [end]: next };
      const kept = keptPoints(connector.object, props, this.#acting.scene);
      this.#acting.commit([{ op: 'set', object: id, props: { ...props, ...kept } }], [id]);
    });
  }
}
