import type { Intent, Engine } from '@zukumi/engine';
import {
  newObject,
  orderBetween,
  type BoardObject,
  type Id,
  type Side,
  type DocumentView,
} from '@zukumi/model';
import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import type { Desk } from '../board/desk';
import { highestOrder } from '../connection/adoption';
import type { Templates } from '../toolbar/templates';
import { connectOperation, isConnectable } from './connect-objects';
import type { NextChoice } from './next-object';

export type Offer = Extract<Intent, { type: 'offer_target' }>;
type Writing = Extract<Intent, { type: 'write' }>;

export interface ConnectingDesk extends Pick<Desk, 'perform'> {
  readonly engine: Pick<Engine, 'bounds' | 'run' | 'setDraft' | 'sizeOf' | 'startConnecting'>;
  readonly session: { readonly view: DocumentView } | null;
}

export interface ConnectingSurroundings {
  desk: () => ConnectingDesk | null;
  readonly selected: ComputedRef<BoardObject[]>;
  readonly mayEdit: ComputedRef<boolean>;
  templates: () => Templates;
  write: (intent: Writing) => void;
  /** Only the person sees the object. */
  isHidden: (object: Id) => boolean;
}

export interface Connecting {
  /** A connector that ends where nothing is, until the person has decided. */
  readonly offer: Readonly<ShallowRef<Offer | null>>;
  /** Open while the person looks for the objects to connect. */
  readonly search: Readonly<ShallowRef<{ readonly start: Id | null } | null>>;
  readonly canConnect: ComputedRef<boolean>;
  readonly canFollow: ComputedRef<boolean>;
  show: (offer: Offer) => void;
  choose: (choice: NextChoice) => Promise<void>;
  leave: () => void;
  connect: () => void;
  /** The same for the button beside the objects. */
  point: (event: Pick<MouseEvent, 'detail'>) => void;
  link: (from: Id, to: Id) => void;
  stop: () => void;
  follow: (side: Side) => void;
}

/** Connects objects without dragging, and offers what may lie at an open end. */
export function useConnecting(surroundings: ConnectingSurroundings): Connecting {
  const { desk, selected, mayEdit, isHidden } = surroundings;
  /** Everybody sees a connector, so it does not lead to a hidden note. */
  const mayConnect = (object: BoardObject): boolean =>
    isConnectable(object) && !isHidden(object.id);
  const isPossible = computed(
    () => mayEdit.value && selected.value.length > 0 && selected.value.every(mayConnect),
  );
  return {
    canConnect: computed(() => isPossible.value && selected.value.length <= 2),
    canFollow: computed(() => isPossible.value && selected.value.length === 1),
    ...useOffer(surroundings),
    ...useLinking(surroundings, isPossible, mayConnect),
    follow: (side) => {
      desk()?.engine.run({ type: 'follow', side });
    },
  };
}

function useOffer(
  surroundings: ConnectingSurroundings,
): Pick<Connecting, 'offer' | 'show' | 'choose' | 'leave'> {
  const { desk } = surroundings;
  const offer = shallowRef<Offer | null>(null);

  function take(): Offer | null {
    const taken = offer.value;
    offer.value = null;
    if (taken !== null) desk()?.engine.setDraft(null);
    return taken;
  }

  return {
    offer,
    show: (wanted) => {
      offer.value = wanted;
      desk()?.engine.setDraft(newObject(wanted.connector, null, 0));
    },
    choose: async (choice) => {
      const taken = take();
      // Brings the text format along, which nobody needs before.
      const { addNext } = await import('./adding-next');
      if (taken !== null) addNext(surroundings, choice, taken);
    },
    // Nothing is wanted there, so the connector ends freely.
    leave: () => {
      const taken = take();
      if (taken !== null) desk()?.perform([taken.connector], [taken.connector.object]);
    },
  };
}

function useLinking(
  { desk, selected, mayEdit, templates }: ConnectingSurroundings,
  isPossible: ComputedRef<boolean>,
  mayConnect: (object: BoardObject) => boolean,
): Pick<Connecting, 'search' | 'connect' | 'point' | 'link' | 'stop'> {
  const search = shallowRef<{ readonly start: Id | null } | null>(null);

  /** Two objects are connected at once, otherwise the person chooses what is missing. */
  function connect(): void {
    if (!mayEdit.value) return;
    const [from, to, more] = selected.value.filter(mayConnect);
    if (from !== undefined && to !== undefined && more === undefined) link(from.id, to.id);
    else search.value = { start: from?.id ?? null };
  }

  function stop(): void {
    search.value = null;
  }

  function link(from: Id, to: Id): void {
    stop();
    const board = desk();
    const view = board?.session?.view;
    if (board === null || view === undefined) return;
    const order = orderBetween(highestOrder(view), null);
    const operation = connectOperation(
      { id: crypto.randomUUID(), from, to, order, template: templates().connector },
      view,
      (id) => board.engine.bounds(id)?.height,
    );
    board.perform([operation], [operation.object]);
  }

  return {
    search,
    connect,
    link,
    stop,
    // The next click chooses where a connector from the single selected object ends.
    point: ({ detail }) => {
      const [from, to] = selected.value;
      // Without a pointer the dialog is easier than walking to the other object.
      if (detail === 0 || from === undefined || to !== undefined) connect();
      else if (isPossible.value) desk()?.engine.startConnecting(from.id);
    },
  };
}
