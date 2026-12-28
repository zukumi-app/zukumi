import {
  withContent,
  type DocumentView,
  type Id,
  type Point,
  type PresentPerson,
} from '@zukumi/model';

export interface ForeignMove {
  readonly key: string;
  readonly objects: ReadonlySet<Id>;
  readonly offset: Point;
}

interface Move {
  objects: Set<Id>;
  target: Point;
  shown: Point;
  /** When the person let go, null while still moving. */
  endedAt: number | null;
  /** Where the objects lay when the move began. */
  readonly from: ReadonlyMap<Id, Point>;
}

/** How quickly a shown position follows the reported one, per millisecond. */
const FOLLOW = 0.03;
/** How long a move stays visible without its entry. Otherwise the objects would jump back for a moment. */
const LONGEST_WAIT = 1000;
const CLOSE = 0.05;

/** Objects other people are dragging right now. Nothing of it is in the document yet. */
export class ForeignMoves {
  reducedMotion = false;
  readonly #moves = new Map<Id, Move>();

  get isEmpty(): boolean {
    return this.#moves.size === 0;
  }

  /** Rises when objects join or leave. */
  revision = 0;

  covers(id: Id): boolean {
    return [...this.#moves.values()].some(({ objects }) => objects.has(id));
  }

  get shown(): ForeignMove[] {
    return [...this.#moves].map(([connection, { objects, shown }]) => ({
      key: `moved-${connection}`,
      objects,
      offset: shown,
    }));
  }

  update(people: readonly PresentPerson[], document: DocumentView, now: number): void {
    const reported = new Map(people.map(({ connection, presence }) => [connection, presence]));
    for (const [connection, move] of this.#moves) {
      const moving = reported.get(connection)?.moving ?? null;
      if (moving === null) move.endedAt ??= now;
    }
    for (const [connection, { moving }] of reported) {
      if (moving === null) continue;
      const known = this.#moves.get(connection);
      const target = { x: moving.dx, y: moving.dy };
      if (known?.endedAt === null) {
        known.target = target;
        continue;
      }
      this.#moves.set(connection, {
        // Only the grabbed objects are reported, not what frames among them hold.
        objects: withContent(moving.objects, document),
        target,
        shown: target,
        endedAt: null,
        from: new Map(
          [...withContent(moving.objects, document)].flatMap((id) => {
            const props = document.get(id)?.props;
            return props === undefined ? [] : [[id, { x: props.x, y: props.y }] as const];
          }),
        ),
      });
      this.revision += 1;
    }
  }

  /** The document has the new position, so the offset must not be added to it any more. */
  settle(ids: ReadonlySet<Id>, document: DocumentView): void {
    for (const move of this.#moves.values()) {
      for (const id of move.objects) {
        if (!ids.has(id)) continue;
        if (isSamePlace(move.from.get(id), document.get(id)?.props)) continue;
        move.objects.delete(id);
        this.revision += 1;
      }
    }
  }

  /** Moves on in time. Returns whether anything still changes without new messages. */
  advance(elapsed: number, now: number): boolean {
    const share = this.reducedMotion ? 1 : 1 - Math.exp(-FOLLOW * elapsed);
    let isMoving = false;
    for (const [connection, move] of this.#moves) {
      const { target, shown, endedAt } = move;
      if (isOver(move, now)) {
        this.#moves.delete(connection);
        this.revision += 1;
        continue;
      }
      const rest = { x: target.x - shown.x, y: target.y - shown.y };
      const isClose = Math.hypot(rest.x, rest.y) < CLOSE;
      move.shown = isClose ? target : { x: shown.x + rest.x * share, y: shown.y + rest.y * share };
      isMoving ||= !isClose || endedAt !== null;
    }
    return isMoving;
  }
}

function isSamePlace(before: Point | undefined, after: Point | undefined): boolean {
  return before?.x === after?.x && before?.y === after?.y;
}

/** The person has let go, and the document has the new places or will not get them any more. */
function isOver({ endedAt, objects }: Move, now: number): boolean {
  return endedAt !== null && (objects.size === 0 || now - endedAt > LONGEST_WAIT);
}
