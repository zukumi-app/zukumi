import type { Id } from '@zukumi/model';
import { readonly, shallowRef } from 'vue';
import { assignTo } from './changing-assignee';
import type { FigureGround } from './figure-ground';
import { inHand } from './figure-in-hand';
import { assignableTargets } from './figure-operations';

/** A person in the hand, so that every click on a note gives it to them. */
export class HeldPerson {
  readonly #ground: FigureGround;
  readonly #held = shallowRef<Id | null>(null);
  readonly held = readonly(this.#held);

  constructor(ground: FigureGround) {
    this.#ground = ground;
  }

  hold(person: Id, stopCarrying: () => void): void {
    const now = this.#ground.current();
    if (now === null || !this.#ground.mayAssign()) return;
    stopCarrying();
    this.#held.value = person;
    const { engine } = now.on;
    // Nothing that was selected before is meant by the clicks that follow.
    engine.select([]);
    engine.run({ type: 'pick_objects', on: true });
    engine.focus();
    globalThis.addEventListener('pointermove', this.#follow);
  }

  letGo(): void {
    if (this.#held.value === null) return;
    this.#held.value = null;
    globalThis.removeEventListener('pointermove', this.#follow);
    this.#ground.board?.engine.run({ type: 'pick_objects', on: false });
    this.#ground.showInHand(null, []);
  }

  give(object: Id): void {
    const ground = this.#ground;
    const person = this.#held.value;
    const now = ground.current();
    const target = now?.view.get(object);
    if (now === null || target === undefined || person === null || ground.isFixed(target)) return;
    const operations = ground.mayAssign() ? assignTo(person, ground.openOnes([target])) : [];
    if (operations.length === 0) return;
    now.on.perform(operations, [], []);
    ground.remember(person);
  }

  /** The figure in the hand goes along with the pointer. A finger has none to go along with. */
  readonly #follow = (next: PointerEvent): void => {
    const person = this.#held.value;
    if (person === null || next.pointerType === 'touch') return;
    const below = this.#ground.below(next, assignableTargets);
    // Over a note the frame around it says enough, and its words stay readable.
    const isFree = below !== null && below.target === undefined;
    const hand = isFree ? inHand(person, below.at, below.view) : null;
    this.#ground.showInHand(below?.target ?? null, hand === null ? [] : [hand]);
  };
}
