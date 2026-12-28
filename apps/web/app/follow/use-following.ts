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

/** Shows what another person sees until the own person does something. */
export function useFollowing(
  people: Readonly<Ref<readonly Followable[]>>,
  show: (view: BoardView) => void,
): {
  followed: Readonly<Ref<Followable | null>>;
  follow: (connection: Id) => void;
  /** Any input of the own person ends it. */
  stop: () => void;
} {
  const followed = shallowRef<Followable | null>(null);

  function follow(connection: Id): void {
    const person = people.value.find((candidate) => candidate.connection === connection) ?? null;
    const before = followed.value;
    followed.value = person;
    const view = person?.view ?? null;
    if (view !== null && !isSame(view, before?.view ?? null)) show(view);
  }

  watch(
    people,
    () => {
      if (followed.value !== null) follow(followed.value.connection);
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
