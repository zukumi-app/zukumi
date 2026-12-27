import type { Id, Point } from '@zukumi/model';

export interface Held {
  readonly objects: ReadonlySet<Id>;
  /** Board units from where the objects lay. */
  readonly offset: Point;
  /** What is in the hand are copies, and the objects still lie where they were. */
  readonly copies: boolean;
  /** Pushed over the board instead of being taken: without the shadow and the frames. */
  readonly isPushed: boolean;
}

/** The objects a person holds. They follow the pointer, and lie where they are let go at once. */
export class Hand {
  held: Held | null = null;
  /** Rises when objects are taken or laid down. */
  revision = 0;

  get offset(): Point {
    return this.held?.offset ?? { x: 0, y: 0 };
  }

  /** Whether an object is in the hand instead of on the board. */
  holds(id: Id): boolean {
    return this.held?.objects.has(id) === true && !this.held.copies;
  }

  lift(objects: Iterable<Id>, isPushed = false): void {
    this.held = { objects: new Set(objects), offset: { x: 0, y: 0 }, copies: false, isPushed };
    this.revision += 1;
  }

  carry(offset: Point, copies = false): void {
    if (this.held === null) return;
    if (copies !== this.held.copies) this.revision += 1;
    this.held = { ...this.held, offset, copies };
  }

  release(): void {
    if (this.held === null) return;
    this.held = null;
    this.revision += 1;
  }
}
