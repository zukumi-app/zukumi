import {
  directionFor,
  layerOrder,
  type BoardObject,
  type DocumentView,
  type Id,
  type Rect,
} from '@zukumi/model';
import { intersects, isSameRect } from '../geometry.ts';
import { holdsAnything } from '../kinds/holding.ts';
import type { CaptionTools } from '../kinds/kind-view.ts';
import { areLaterPartsHere, isLaterKind, needsLaterParts } from '../later/index.ts';
import {
  type TextTools,
  type KnownText,
  type SceneObject,
  type WritingText,
  NO_WAY,
  obstacleRect,
} from './scene-object.ts';
import { hasCaptions } from './text-drawing.ts';
import { Arranged } from './arranged.ts';
import { Arrangement } from './arrangement.ts';
import { Deriving } from './deriving.ts';
import { Protection } from './protection.ts';
import type { SceneHost } from './scene-host.ts';
import { SceneTexts } from './texts.ts';
import { SceneWays } from './ways.ts';

/** Few enough to look at the clock in time, and enough to pay for looking at all connectors. */
const RENEWED_TOGETHER = 100;

/** All objects of a scene with what is derived from them, kept up to date with the document. */
export class SceneObjects implements SceneHost {
  /** Rises with every visible change. */
  revision = 0;
  readonly protection = new Protection();
  readonly #arranged = new Arranged();
  readonly #texts = new SceneTexts(this, this.#arranged);
  readonly #arrangement = new Arrangement(this, this.#arranged, this.#texts);
  readonly #ways = new SceneWays(this, (id) => this.#arrangement.placed(id));
  readonly #deriving = new Deriving(this.#texts, this.#ways, this.#arranged);
  readonly #entries = new Map<Id, SceneObject>();
  /** Changed in the document, but nobody has looked since. Null without any. */
  #late: Set<Id> | null = null;
  /** With texts that were laid out by other tools. */
  readonly #outdated = new Set<Id>();
  readonly #overrides = new Map<Id, BoardObject>();
  #view: DocumentView | null = null;
  #layers: SceneObject[] | null = null;
  #members: ReadonlyMap<Id, readonly Id[]> | null = null;
  /** What only this person sees, as of its last change. Nothing else lies or runs differently because of it. */
  readonly #apart = new Set<Id>();
  /** Objects whose kind is still loading. They appear with it. */
  readonly #missing = new Set<Id>();
  readonly #onError: (error: unknown) => void;
  readonly #onMissing: () => void;
  readonly #isApart: (id: Id) => boolean;

  constructor(
    onError: (error: unknown) => void,
    onMissing: () => void = () => undefined,
    isApart: (id: Id) => boolean = () => false,
  ) {
    this.#onError = onError;
    this.#onMissing = onMissing;
    this.#isApart = isApart;
  }

  get texts(): SceneTexts {
    return this.#texts;
  }

  get ways(): SceneWays {
    return this.#ways;
  }

  get arrangement(): Arrangement {
    return this.#arrangement;
  }

  get view(): DocumentView | null {
    return this.#view;
  }

  onError(error: unknown): void {
    this.#onError(error);
  }

  isApart(id: Id): boolean {
    return this.#apart.has(id);
  }

  get(id: Id): SceneObject | undefined {
    return this.#objects.get(id);
  }

  all(): Iterable<SceneObject> {
    return this.#objects.values();
  }

  derive(object: BoardObject, known: SceneObject | undefined): SceneObject {
    return this.#deriving.derive(object, known);
  }

  /** As of the latest change, whoever asks first. */
  get #objects(): Map<Id, SceneObject> {
    this.catchUp();
    return this.#entries;
  }

  /** From bottom to top. */
  get layers(): readonly SceneObject[] {
    this.catchUp();
    if (this.#layers === null) {
      const ordered = layerOrder([...this.#objects.values()].map(({ object }) => object));
      this.#layers = ordered.flatMap(({ id }) => this.#objects.get(id) ?? []);
      this.#layers.forEach((entry, layer) => {
        entry.layer = layer;
      });
    }
    return this.#layers;
  }

  /** All objects of a group, also of the groups within it. */
  membersOf(group: Id): readonly Id[] {
    this.catchUp();
    this.#members ??= membersByGroup(this.layers);
    return this.#members.get(group) ?? [];
  }

  /** Whether changes wait until somebody looks. */
  get isBehind(): boolean {
    return this.#late !== null;
  }

  /** For changes so large that taking them in should not hold up what has caused them. */
  refreshLater(ids: Iterable<Id>): void {
    this.#late = new Set([...(this.#late ?? []), ...ids]);
    this.revision += 1;
  }

  catchUp(): void {
    const late = this.#late;
    if (late === null) return;
    this.#late = null;
    this.refresh(late);
  }

  /** To be refreshed once the kinds are there, with the notes that lie in a stack among them. */
  takeMissing(): ReadonlySet<Id> {
    this.catchUp();
    const held = [...(this.#view?.ids() ?? [])].filter((id) =>
      this.#missing.has(this.#view?.get(id)?.props.parent ?? ''),
    );
    const missing = new Set([...this.#missing, ...held]);
    this.#missing.clear();
    // The object itself is the same, only what draws it is new.
    for (const id of missing) {
      const entry = this.#entries.get(id);
      if (entry !== undefined) entry.group = null;
    }
    // Until now, some objects could not say what stands on them.
    this.#texts.forgetCaptions();
    return missing;
  }

  /** Without tools, for example before the font is there, objects appear without text. */
  setTextTools(tools: TextTools | null): void {
    this.#texts.tools = tools;
    const ids = [...this.#objects.keys(), ...this.#arranged.folded];
    this.#entries.clear();
    this.#outdated.clear();
    this.#ways.forgetObstacles();
    this.refresh(ids);
  }

  /**
   * The same for a board that somebody works on. The affected texts stay as they are until their turn
   * comes.
   */
  replaceTextTools(
    tools: TextTools,
    isAffected: (object: BoardObject) => boolean = () => true,
  ): void {
    this.#texts.tools = tools;
    for (const [id, { object }] of this.#objects) {
      if (id === this.#texts.writing?.object || isAffected(object)) this.#outdated.add(id);
    }
  }

  /**
   * Lays out waiting texts for some milliseconds, those in the visible area first. Returns whether
   * some are left.
   */
  renewTexts(budget: number, visible: Rect): boolean {
    if (this.#outdated.size === 0) return false;
    const start = performance.now();
    const isVisible = (id: Id): boolean => {
      const extent = this.#objects.get(id)?.extent;
      return extent !== undefined && intersects(extent, visible);
    };
    const waiting = Map.groupBy(this.#outdated, isVisible);
    const ids = [...(waiting.get(true) ?? []), ...(waiting.get(false) ?? [])];
    for (let at = 0; at < ids.length; at += RENEWED_TOGETHER) {
      this.#renew(ids.slice(at, at + RENEWED_TOGETHER));
      if (performance.now() - start >= budget) break;
    }
    return this.#outdated.size > 0;
  }

  #renew(ids: readonly Id[]): void {
    const laidOut = ids.filter((id) => this.#objects.get(id)?.isLaidOut === true);
    for (const id of ids) {
      this.#outdated.delete(id);
      const entry = this.#objects.get(id);
      // Without its way, a connector is derived anew as well.
      const bare = {
        texts: new Map<string, KnownText>(),
        way: NO_WAY,
        group: null,
        isLaidOut: false,
      };
      if (entry !== undefined) this.#entries.set(id, { ...entry, ...bare });
    }
    this.refresh(ids);
    // No text disappears that was there before.
    for (const id of laidOut) {
      const entry = this.#objects.get(id);
      if (entry !== undefined) this.layOut(entry);
    }
  }

  /** What texts depend on that are not written by people, for example a date. */
  setCaptionTools(tools: CaptionTools): void {
    const turns = directionFor(this.#texts.captionTools.language) !== directionFor(tools.language);
    this.#texts.captionTools = tools;
    this.#texts.forgetCaptions();
    const isAffected = (object: BoardObject): boolean =>
      hasCaptions(object) || (turns && (object.kind === 'table' || object.kind === 'kanban'));
    const ids = [...this.#objects.values()].flatMap(({ object }) =>
      isAffected(object) ? object.id : [],
    );
    if (ids.length > 0) this.refresh(ids);
  }

  /** For objects whose other texts have changed without a change to the objects. */
  refreshCaptions(ids: readonly Id[]): void {
    const entries = ids.flatMap((id) => this.#objects.get(id) ?? []);
    for (const { object } of entries) this.#texts.forgetCaptionsOf(object);
    if (entries.length > 0) this.refresh(entries.map(({ object }) => object.id));
  }

  load(view: DocumentView): void {
    this.#view = view;
    this.#late = null;
    this.#entries.clear();
    this.#outdated.clear();
    this.#ways.forgetObstacles();
    this.#ways.clear();
    this.#arrangement.clear();
    this.refresh([...view.ids(), ...this.#overrides.keys()]);
  }

  /** Shows an object differently from the document, or one that is not in it. */
  override(id: Id, object: BoardObject | null): void {
    if (object === null) this.#overrides.delete(id);
    else this.#overrides.set(id, object);
    this.refresh([id]);
  }

  /** The same for several at once, which only looks for the ways of connectors once. */
  overrideAll(objects: readonly BoardObject[]): void {
    for (const object of objects) this.#overrides.set(object.id, object);
    this.refresh(objects.map(({ id }) => id));
  }

  /** A field someone writes in is not drawn, but counts for the size of the object. */
  setWriting(writing: WritingText | null): void {
    const ids = [this.#texts.writing?.object, writing?.object].filter((id) => id !== undefined);
    this.#texts.writing = writing;
    // Without a change to the object, a drawing without its letters would stay.
    for (const entry of ids.flatMap((id) => this.#objects.get(id) ?? [])) entry.group = null;
    this.refresh(ids);
  }

  /** Titles of frames and lanes grow when the board gets small. */
  setZoom(zoom: number): void {
    if (!this.#texts.setZoom(zoom)) return;
    const holders = [...this.#objects.values()].filter(({ object }) => holdsAnything(object));
    if (holders.length > 0) this.refresh(holders.map(({ object }) => object.id));
  }

  /** Lays out the texts of an object. Returns whether that was still to be done. */
  layOut(entry: SceneObject): boolean {
    if (entry.isLaidOut || this.#texts.tools === null) return false;
    this.#texts.layOutAll(entry);
    entry.isLaidOut = true;
    entry.group = null;
    this.revision += 1;
    return true;
  }

  /**
   * Searches ways around obstacles for some milliseconds. Until then such connectors run straight.
   * Returns whether some are left.
   */
  route(budget: number): boolean {
    this.catchUp();
    if (this.#ways.isWaiting) {
      for (const id of this.#ways.work(budget)) this.#put(id);
      this.revision += 1;
    }
    return this.#ways.isWaiting;
  }

  attempt<Result>(act: () => Result, otherwise: Result): Result {
    try {
      return act();
    } catch (error) {
      this.#onError(error);
      return otherwise;
    }
  }

  current(id: Id): BoardObject | undefined {
    const object = this.#overrides.get(id) ?? this.#view?.get(id);
    if (object === undefined || areLaterPartsHere() || !needsLaterParts(object)) return object;
    const isFirst = this.#missing.size === 0;
    this.#missing.add(id);
    if (isFirst) this.#onMissing();
    return isLaterKind(object.kind) ? undefined : object;
  }

  refresh(ids: Iterable<Id>): void {
    this.catchUp();
    this.#members = null;
    this.protection.forget();
    const changed = new Set(ids);
    const before = this.#ways.rectsInTheWay(changed);
    for (const id of changed) this.#setApart(id);
    const holders = this.#arrangement.followAll(changed);
    const connectors = new Set([...changed].filter((id) => this.current(id)?.kind === 'connector'));
    for (const id of changed) if (!connectors.has(id)) this.#put(id);
    for (const holder of holders) {
      for (const id of this.#arrangement.arrange(holder)) {
        this.#put(id);
        changed.add(id);
      }
    }
    // Their ends depend on where all other objects lie now.
    for (const id of this.#ways.affectedBy(changed, before, connectors)) this.#put(id);
    this.revision += 1;
  }

  #setApart(id: Id): void {
    const isApart = this.#isApart(id);
    if (isApart === this.#apart.has(id)) return;
    if (isApart) this.#apart.add(id);
    else this.#apart.delete(id);
    this.#ways.forgetObstacles();
  }

  #put(id: Id): void {
    const object = this.#arranged.folded.has(id) ? undefined : this.#arrangement.placed(id);
    const known = this.#entries.get(id);
    this.#ways.note(id, object?.kind === 'connector');
    // One that cannot be placed is missing from the picture, and nothing else is.
    const entry =
      object === undefined
        ? null
        : this.attempt<SceneObject | null>(() => this.#deriving.derive(object, known), null);
    if (entry === null) {
      if (this.#entries.delete(id)) this.#layers = null;
      this.#ways.forgetObstacles();
      return;
    }
    this.#entries.set(id, entry);
    if (!isSameRect(obstacleRect(known), obstacleRect(entry))) this.#ways.forgetObstacles();
    if (this.#layers !== null && known !== undefined && isInPlace(known, entry)) {
      this.#layers[known.layer] = entry;
    } else {
      this.#layers = null;
    }
  }
}

/** Whether nothing about the order of the layers can be different. */
function isInPlace({ object: { props } }: SceneObject, { object }: SceneObject): boolean {
  return props.order === object.props.order && props.parent === object.props.parent;
}

function membersByGroup(layers: readonly SceneObject[]): Map<Id, Id[]> {
  const members = new Map<Id, Id[]>();
  for (const { object } of layers) {
    for (const group of object.props.groups) {
      const known = members.get(group);
      if (known === undefined) members.set(group, [object.id]);
      else known.push(object.id);
    }
  }
  return members;
}
