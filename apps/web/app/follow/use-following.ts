import type { Id } from '@zukumi/model';
import type { BoardView, PersonRef } from '@zukumi/model/service';
import { readonly, shallowRef, watch, type Ref } from 'vue';

/** Somebody on the board with what they see, `null` if unknown. */
export interface Followable {
  readonly connection: Id;
  readonly name: string | null;
  readonly label: PersonRef['label'];
  readonly view: BoardView | null;
}

export interface FollowingPorts {
  /** What the own person sees. */
  view: () => BoardView | null;
  show: (view: BoardView) => void;
}

/** So long the own view may come back from somebody who has begun to follow at the same moment. */
const echoMs = 3_000;

/** Shows what another person sees until the own person does something. */
export function useFollowing(
  people: Readonly<Ref<readonly Followable[]>>,
  { view: ownView, show }: FollowingPorts,
): {
  followed: Readonly<Ref<Followable | null>>;
  follow: (connection: Id) => void;
  /** Any input of the own person ends it. */
  stop: () => void;
} {
  const followed = shallowRef<Followable | null>(null);

  let left: { readonly view: BoardView | null; readonly at: number } | null = null;

  /** Two people who follow each other would otherwise swap their views again and again. */
  function isEcho(view: BoardView): boolean {
    return left !== null && Date.now() - left.at < echoMs && isSame(view, left.view);
  }

  function follow(connection: Id): void {
    left = { view: ownView(), at: Date.now() };
    keepUp(connection);
  }

  function keepUp(connection: Id): void {
    const person = people.value.find((candidate) => candidate.connection === connection) ?? null;
    const before = followed.value;
    followed.value = person;
    const view = person?.view ?? null;
    if (view === null || isSame(view, before?.view ?? null) || isEcho(view)) return;
    show(view);
  }

  watch(
    people,
    () => {
      if (followed.value !== null) keepUp(followed.value.connection);
    },
    { flush: 'sync' },
  );

  return {
    followed: readonly(followed),
    follow,
    stop: () => {
      followed.value = null;
    },
  };
}

function isSame(one: BoardView, other: BoardView | null): boolean {
  return (
    one.zoom === other?.zoom && one.center.x === other.center.x && one.center.y === other.center.y
  );
}
