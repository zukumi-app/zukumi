import { compareInStack, type BoardObject, type Id, type ObjectOf } from '@zukumi/model';
import { changedObject } from '../assembled.ts';
import { later } from '../later/index.ts';
import type { Topic } from '../mindmap/tree.ts';
import { type KnownText, NO_WAY } from './scene-object.ts';
import type { Arranged } from './arranged.ts';
import type { SceneHost } from './scene-host.ts';
import type { SceneTexts } from './texts.ts';

/** What puts its objects in their places: kanbans, stacks and mind maps. */
export class Arrangement {
  /** Cards by their kanban, notes by their stack, and topics by the one they belong to. */
  readonly #followers = new Map<Id, Set<Id>>();
  readonly #leaders = new Map<Id, Id>();
  readonly #host: SceneHost;
  readonly #arranged: Arranged;
  readonly #texts: SceneTexts;

  constructor(host: SceneHost, arranged: Arranged, texts: SceneTexts) {
    this.#host = host;
    this.#arranged = arranged;
    this.#texts = texts;
  }

  clear(): void {
    this.#followers.clear();
    this.#leaders.clear();
    this.#arranged.clear();
  }

  leaderOf(id: Id): Id | undefined {
    return this.#leaders.get(id);
  }

  /** Takes in who holds the changed objects now. Returns the holders that have to arrange anew. */
  followAll(changed: ReadonlySet<Id>): ReadonlySet<Id> {
    const holders = new Set<Id>();
    const note = (id: Id | undefined): void => {
      const holder = id === undefined ? null : this.#holderOf(id);
      if (holder !== null) holders.add(holder);
    };
    // Both the one that has held an object and the one that holds it now have to be arranged.
    for (const id of changed) note(this.#leaders.get(id));
    for (const id of changed) this.#follow(id);
    for (const id of changed) {
      note(id);
      if (this.#host.current(id) !== undefined) continue;
      for (const follower of this.#followers.get(id) ?? []) note(follower);
    }
    return holders;
  }

  /** The kanban of a card, or the stack of a note. Frames leave everything where it is. */
  #arrangerOf(object: BoardObject | undefined): Id | null {
    if (object?.kind !== 'card' && object?.kind !== 'note') return null;
    const { parent } = object.props;
    if (parent === null || this.#host.isApart(object.id)) return null;
    const arranging = object.kind === 'card' ? 'kanban' : 'stack';
    return this.#host.current(parent)?.kind === arranging ? parent : null;
  }

  /** What arranges the object: a kanban, a stack, or the topic in the middle of a mind map. */
  #holderOf(id: Id): Id | null {
    const object = this.#host.current(id);
    if (object?.kind === 'kanban' || object?.kind === 'stack') return id;
    return object?.kind === 'mindmap_node' ? this.#rootOf(id) : this.#arrangerOf(object);
  }

  #rootOf(topic: Id): Id {
    const seen = new Set([topic]);
    for (let root = topic; ;) {
      const above = this.#leaders.get(root);
      // Until the server has answered, topics can belong to each other in a circle.
      if (above === undefined || seen.has(above)) return root;
      if (this.#host.current(above)?.kind !== 'mindmap_node') return root;
      seen.add(above);
      root = above;
    }
  }

  /** The notes of a stack, the top one first. They are as they were saved. */
  notesIn(stack: Id): ObjectOf<'note'>[] {
    const notes = [...(this.#followers.get(stack) ?? [])].flatMap((id) => {
      const note = this.#host.current(id);
      return note?.kind === 'note' ? note : [];
    });
    return notes.sort(compareInStack);
  }

  /** The cards of a kanban board in no particular order. */
  cardsIn(kanban: Id): ObjectOf<'card'>[] {
    return [...(this.#followers.get(kanban) ?? [])].flatMap((id) => {
      const card = this.#host.current(id);
      return card?.kind === 'card' ? card : [];
    });
  }

  /** Remembers on what the place of an object depends. */
  #follow(id: Id): void {
    const object = this.#host.current(id);
    const leader = object?.kind === 'mindmap_node' ? object.props.branch : this.#arrangerOf(object);
    this.#arranged.places.delete(id);
    this.#arranged.folded.delete(id);
    const before = this.#leaders.get(id);
    if (before !== undefined) this.#followers.get(before)?.delete(id);
    if (leader === null) {
      this.#leaders.delete(id);
      return;
    }
    this.#leaders.set(id, leader);
    const others = this.#followers.get(leader) ?? new Set<Id>();
    this.#followers.set(leader, others.add(id));
  }

  /** All topics that belong to one, over any number of others. */
  topicsBelow(id: Id): ReadonlySet<Id> {
    const found = new Set(this.#followers.get(id));
    // A set also visits what is added on the way.
    for (const each of found) {
      for (const next of this.#followers.get(each) ?? []) if (next !== id) found.add(next);
    }
    return found;
  }

  /** Puts everything in its place that the holder arranges. Returns what has moved. */
  arrange(holder: Id): Iterable<Id> {
    const object = this.#host.current(holder);
    return this.#host.attempt(() => {
      if (object?.kind === 'kanban') return this.#arrangeCards(object);
      if (object?.kind === 'stack') return this.#arrangeNotes(object);
      return object?.kind === 'mindmap_node' ? this.#arrangeTopics(object) : [];
    }, []);
  }

  #arrangeCards(kanban: ObjectOf<'kanban'>): Id[] {
    const cards = this.cardsIn(kanban.id);
    const known = this.#host.get(kanban.id)?.texts ?? new Map<string, KnownText>();
    const { rects, height } = later().placesOfCards(
      kanban,
      cards,
      this.#texts.surroundingsOf({ object: kanban, texts: known }),
      (card, width) => {
        const texts = new Map(this.#host.get(card.id)?.texts);
        return this.#texts.sizeOf({ ...card, props: { ...card.props, width } }, texts).height;
      },
    );
    this.#arranged.heights.set(kanban.id, height);
    for (const [id, { x, y, width }] of rects) {
      this.#arranged.places.set(id, { x, y, props: { width }, way: NO_WAY });
    }
    const arranged = [kanban.id, ...rects.keys()];
    return arranged;
  }

  #arrangeNotes(stack: ObjectOf<'stack'>): Id[] {
    const notes = this.notesIn(stack.id);
    const { x, y, format, scale, fan } = stack.props;
    const places = later().placesInStack(stack, notes.length);
    for (const [index, { id }] of notes.entries()) {
      if (fan === 'closed' && index > 0) this.#arranged.folded.add(id);
      else this.#arranged.folded.delete(id);
      const props = { format, scale, rotation: 0 };
      this.#arranged.places.set(id, { x: x + (places[index] ?? 0), y, props, way: NO_WAY });
    }
    this.#arranged.papers.set(
      stack.id,
      notes.map(({ props: { color } }) => color),
    );
    // The number of notes is its text.
    this.#texts.forgetCaptionsOf(stack);
    const arranged = [stack.id, ...notes.map(({ id }) => id)];
    return arranged;
  }

  #arrangeTopics(root: ObjectOf<'mindmap_node'>): Id[] {
    const below = this.topicsBelow(root.id);
    const topicOf = (topic: ObjectOf<'mindmap_node'>): Topic => {
      const { id, props } = topic;
      const texts = new Map(this.#host.get(id)?.texts);
      return { id, ...props, ...this.#texts.sizeOf(topic, texts) };
    };
    const topics = [...below].flatMap((id) => {
      const topic = this.#host.current(id);
      return topic?.kind === 'mindmap_node' ? topicOf(topic) : [];
    });
    const { arrangeTree, wayToBranch } = later();
    const { rects, hidden } = arrangeTree(topicOf(root), root.props, topics);
    for (const id of [root.id, ...below]) this.#arranged.hiddenTopics.delete(id);
    for (const [id, count] of hidden) this.#arranged.hiddenTopics.set(id, count);
    for (const { id, branch } of topics) {
      const [rect, from] = [rects.get(id), rects.get(branch ?? '')];
      if (rect === undefined || from === undefined) {
        this.#arranged.folded.add(id);
        this.#arranged.places.delete(id);
        continue;
      }
      this.#arranged.folded.delete(id);
      const { x, y } = rect;
      this.#arranged.places.set(id, { x, y, props: {}, way: wayToBranch(rect, from) });
    }
    // The number of hidden topics is one of its texts.
    this.#texts.forgetCaptionsOf(root);
    const arranged = [root.id, ...below];
    return arranged;
  }

  /** The object as it is shown, where others decide about its place. */
  placed(id: Id): BoardObject | undefined {
    const object = this.#host.current(id);
    const place = this.#arranged.places.get(id);
    if (object === undefined || place === undefined) return object;
    const { x, y } = place;
    return changedObject(object, { x, y, ...place.props });
  }
}
