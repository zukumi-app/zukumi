import {
  assigneesOf,
  contentRows,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectOf,
} from '@zukumi/model';
import { shortText } from '../announce/describe-change';
import { framesInOrder } from '../frames/frame-order';

export interface Summary {
  /** With the number of texts in each, in the order people have given them. */
  readonly frames: readonly { readonly id: Id; readonly title: string; readonly texts: number }[];
  /** Equal numbers share a place. */
  readonly ranking: readonly {
    readonly id: Id;
    readonly name: string;
    readonly votes: number;
    readonly place: number;
  }[];
  readonly cards: readonly {
    readonly id: Id;
    readonly title: string;
    readonly assignees: readonly Id[];
    readonly due: string | null;
    readonly done: boolean;
  }[];
}

/** What a workshop has led to. Only what stands on the board now counts. */
export function summaryOf(view: DocumentView, votes: ReadonlyMap<Id, number>): Summary {
  const objects = [...view.ids()].flatMap((id) => view.get(id) ?? []);
  const parents = new Map(objects.map(({ id, props }) => [id, props.parent]));
  const rows = contentRows(objects, { get: (id) => view.get(id), votes });

  const texts = new Map<Id, number>();
  for (const { object } of rows) {
    let holder = parents.get(object) ?? null;
    while (holder !== null) {
      texts.set(holder, (texts.get(holder) ?? 0) + 1);
      holder = parents.get(holder) ?? null;
    }
  }
  const ranked = [...votes]
    .flatMap(([id, count]) => {
      const object = view.get(id);
      return object === undefined || count === 0
        ? []
        : [{ id, name: shortText(object), votes: count }];
    })
    .sort((a, b) => b.votes - a.votes);
  // The first one with a number decides, so it comes last.
  const places = new Map(
    ranked.map(({ votes: count }, index) => [count, index + 1] as const).reverse(),
  );

  return {
    frames: framesInOrder(objects).map((frame) => ({
      id: frame.id,
      title: shortText(frame),
      texts: texts.get(frame.id) ?? 0,
    })),
    ranking: ranked.map((entry) => ({
      ...entry,
      place: places.get(entry.votes) ?? ranked.length,
    })),
    cards: objects.filter(isCard).map((card) => ({
      id: card.id,
      title: shortText(card),
      assignees: assigneesOf(card),
      due: card.props.due,
      done: card.props.done,
    })),
  };
}

function isCard(object: BoardObject): object is BoardObject & ObjectOf<'card'> {
  return object.kind === 'card';
}
