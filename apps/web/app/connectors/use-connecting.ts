import type { Intent } from '@zukumi/engine';
import { newObject, orderBetween, type BoardObject, type Id, type Side } from '@zukumi/model';
import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import type { Desk } from '../board/desk';
import { highestOrder } from '../connection/adoption';
import type { Templates } from '../toolbar/templates';
import { connectOperation, isConnectable } from './connect-objects';
import type { NextChoice } from './next-object';

type Offer = Extract<Intent, { type: 'offer_target' }>;
type Writing = Extract<Intent, { type: 'write' }>;

export interface ConnectingSurroundings {
  desk(): Desk | null;
  readonly selected: ComputedRef<BoardObject[]>;
  readonly mayEdit: ComputedRef<boolean>;
  templates(): Templates;
  write(intent: Writing): void;
  /** Only the person sees the object. */
  isHidden(object: Id): boolean;
}

/** Connects objects without dragging, and offers what may lie at an open end. */
export function useConnecting({
  desk,
  selected,
  mayEdit,
  templates,
  write,
  isHidden,
}: ConnectingSurroundings): {
  /** A connector that ends where nothing is, until the person has decided. */
  offer: Readonly<ShallowRef<Offer | null>>;
  /** Open while the person looks for the objects to connect. */
  search: Readonly<ShallowRef<{ readonly start: Id | null } | null>>;
  canConnect: ComputedRef<boolean>;
  canFollow: ComputedRef<boolean>;
  show: (offer: Offer) => void;
  choose: (choice: NextChoice) => Promise<void>;
  leave: () => void;
  connect: () => void;
  /** The same for the button beside the objects. */
  point: (event: Pick<MouseEvent, 'detail'>) => void;
  link: (from: Id, to: Id) => void;
  stop: () => void;
  follow: (side: Side) => void;
} {
  const offer = shallowRef<Offer | null>(null);
  const search = shallowRef<{ readonly start: Id | null } | null>(null);

  /** Everybody sees a connector, so it does not lead to a hidden note. */
  const mayConnect = (object: BoardObject): boolean =>
    isConnectable(object) && !isHidden(object.id);
  const isPossible = computed(
    () => mayEdit.value && selected.value.length > 0 && selected.value.every(mayConnect),
  );

  function show(wanted: Offer): void {
    offer.value = wanted;
    desk()?.engine.setDraft(newObject(wanted.connector, null, 0));
  }

  function take(): Offer | null {
    const taken = offer.value;
    offer.value = null;
    if (taken !== null) desk()?.engine.setDraft(null);
    return taken;
  }

  /** Object and connector are one step. */
  async function choose(choice: NextChoice): Promise<void> {
    const taken = take();
    // Brings the text format along, which nobody needs before.
    const [{ copiesOf }, { endingAt, nextObject, wayToEnd }] = await Promise.all([
      import('../clipboard/copies'),
      import('./next-object'),
    ]);
    const board = desk();
    const view = board?.session?.view;
    const from = taken === null ? undefined : view?.get(taken.from);
    if (board === null || view === undefined || taken === null || from === undefined) return;
    const { connector } = taken;
    const next = nextObject(choice, from, templates());
    const { operations, select } = copiesOf([next], {
      view,
      by: wayToEnd(next, connector),
      above: connector.props.order,
      newId: () => crypto.randomUUID(),
    });
    const [object] = select;
    if (object === undefined) return;
    board.perform([...operations, endingAt(connector, object)], [object]);
    const created = view.get(object);
    if (created === undefined) return;
    write({ type: 'write', object: created, field: 'text', draft: false, caret: 'end' });
  }

  /** Nothing is wanted there, so the connector ends freely. */
  function leave(): void {
    const taken = take();
    if (taken !== null) desk()?.perform([taken.connector], [taken.connector.object]);
  }

  /** Two objects are connected at once, otherwise the person chooses what is missing. */
  function connect(): void {
    if (!mayEdit.value) return;
    const [from, to, more] = selected.value.filter(mayConnect);
    if (from !== undefined && to !== undefined && more === undefined) link(from.id, to.id);
    else search.value = { start: from?.id ?? null };
  }

  /** The next click chooses where a connector from the single selected object ends. */
  function point({ detail }: Pick<MouseEvent, 'detail'>): void {
    const [from, to] = selected.value;
    // Without a pointer the dialog is easier than walking to the other object.
    if (detail === 0 || from === undefined || to !== undefined) connect();
    else if (isPossible.value) desk()?.engine.startConnecting(from.id);
  }

  function stop(): void {
    search.value = null;
  }

  function link(from: Id, to: Id): void {
    stop();
    const board = desk();
    const view = board?.session?.view;
    if (board === null || view === undefined) return;
    const operation = connectOperation(
      {
        id: crypto.randomUUID(),
        from,
        to,
        order: orderBetween(highestOrder(view), null),
        template: templates().connector,
      },
      view,
      (id) => board.engine.bounds(id)?.height,
    );
    board.perform([operation], [operation.object]);
  }

  return {
    offer,
    search,
    canConnect: computed(() => isPossible.value && selected.value.length <= 2),
    canFollow: computed(() => isPossible.value && selected.value.length === 1),
    show,
    choose,
    leave,
    connect,
    point,
    link,
    stop,
    follow: (side) => {
      desk()?.engine.run({ type: 'follow', side });
    },
  };
}
