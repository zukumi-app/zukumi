import type { Id } from '@zukumi/model';
import type { Acting } from './acting.ts';
import type { Joining } from './joining.ts';
import type { Placing } from './placing.ts';

/** Joining objects. Nothing of it happens before the code is there, but then all of it in turn. */
export class LateJoining {
  readonly #acting: Acting;
  readonly #placing: Placing;
  #joining: Joining | null = null;

  constructor(acting: Acting, placing: Placing) {
    this.#acting = acting;
    this.#placing = placing;
  }

  use(act: (joining: Joining) => void): void {
    this.#acting.withLaterWork(({ Joining: Ready }) => {
      this.#joining ??= new Ready(this.#acting, this.#placing);
      act(this.#joining);
    });
  }

  get docking(): Joining['docking'] {
    return this.#joining?.docking ?? null;
  }

  /** Tells once a connector has ended at the object, never if it cannot. */
  finishAt(target: Id, finished: () => void): void {
    this.use((joining) => {
      if (joining.finishAt(target)) finished();
    });
  }
}
