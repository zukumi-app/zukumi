import type { BoardObject, DocumentView, Id, ObjectKind, Operation, Point } from '@zukumi/model';
import type { FigureGround, PointerPlace } from './figure-ground';

/** What happens if the person lets go now. */
export interface Outcome {
  readonly operations: readonly Operation[];
  /** Selected afterwards. */
  readonly objects: readonly Id[];
  /** The figure in the hand comes first. */
  readonly shown: readonly BoardObject[];
  /** Who is in charge of something afterwards. */
  readonly assignee?: Id;
  readonly isRefused?: boolean;
}

type OutcomeOf = (target: BoardObject | undefined, at: Point, view: DocumentView) => Outcome | null;

/** Follows a pointer until it is up. What happens then depends on what is below it. */
export class Carrying {
  readonly #ground: FigureGround;
  /** Ends what is being carried, null while nothing is. */
  #end: (() => void) | null = null;

  constructor(ground: FigureGround) {
    this.#ground = ground;
  }

  stop(): void {
    this.#end?.();
  }

  begin(begun: PointerPlace, kinds: readonly ObjectKind[], outcomeOf: OutcomeOf): void {
    this.stop();
    if (this.#ground.current() === null) return;
    const { pointerId } = begun;
    const listening = new AbortController();
    const { signal } = listening;
    /** Null while the pointer is not over the canvas. */
    let outcome: Outcome | null = null;

    const follow = (next: PointerPlace): void => {
      if (next.pointerId === pointerId) outcome = this.#show(next, kinds, outcomeOf);
    };
    const stop = (): void => {
      outcome = null;
      this.#ground.showInHand(null, []);
      this.#end = null;
      listening.abort();
    };
    /** Firefox never tells that the button was let go outside of the window. */
    const move = (next: PointerEvent): void => {
      if (next.pointerId === pointerId && next.buttons === 0) stop();
      else follow(next);
    };
    const drop = (next: PointerEvent): void => {
      if (next.pointerId !== pointerId) return;
      follow(next);
      const reached = outcome;
      stop();
      this.#carryOut(reached);
    };
    const cancel = (next: KeyboardEvent): void => {
      if (next.key !== 'Escape') return;
      next.stopPropagation();
      stop();
    };
    this.#end = stop;
    globalThis.addEventListener('pointermove', move, { signal });
    globalThis.addEventListener('pointerup', drop, { signal });
    globalThis.addEventListener('pointercancel', stop, { signal });
    globalThis.addEventListener('keydown', cancel, { capture: true, signal });
    follow(begun);
  }

  #show(place: PointerPlace, kinds: readonly ObjectKind[], outcomeOf: OutcomeOf): Outcome | null {
    const below = this.#ground.below(place, kinds);
    const outcome = below === null ? null : outcomeOf(below.target, below.at, below.view);
    const isTaken = outcome !== null && outcome.isRefused !== true;
    this.#ground.showInHand(isTaken ? (below?.target ?? null) : null, outcome?.shown ?? []);
    return outcome;
  }

  #carryOut(outcome: Outcome | null): void {
    const now = this.#ground.current();
    if (outcome?.isRefused === true) this.#ground.refuse();
    if (now === null || outcome === null || outcome.operations.length === 0) return;
    now.on.perform(outcome.operations, outcome.objects, []);
    this.#ground.remember(outcome.assignee ?? null);
  }
}
