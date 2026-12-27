import {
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
    readonly assignee: Id | null;
    readonly due: string | null;
    readonly done: boolean;
  }[];
}

/** What a workshop has led to. Only what stands on the board now counts. */
export function summaryOf(view: DocumentView, votes: ReadonlyMap<Id, number>): Summary {
  const objects = [...view.ids()].flatMap((id) => view.get(id) ?? []);
  const parents = new Map(objects.map(({ id, props }) => [id, props.parent]));
  const rows = contentRows(objects, { get: (id) => view.get(id), votes });

  const isWithin = (object: Id, frame: Id): boolean => {
    const parent = parents.get(object) ?? null;
    return parent !== null && (parent === frame || isWithin(parent, frame));
  };
  const ranked = [...votes]
    .flatMap(([id, count]) => {
      const object = view.get(id);
      return object === undefined || count === 0
        ? []
        : [{ id, name: shortText(object), votes: count }];
    })
    .sort((a, b) => b.votes - a.votes);

  return {
    frames: framesInOrder(objects).map((frame) => ({
      id: frame.id,
      title: shortText(frame),
      texts: rows.filter(({ object }) => isWithin(object, frame.id)).length,
    })),
    ranking: ranked.map((entry) => ({
      ...entry,
      place: ranked.findIndex((other) => other.votes === entry.votes) + 1,
    })),
    cards: objects.filter(isCard).map((card) => ({
      id: card.id,
      title: shortText(card),
      assignee: card.props.assignee,
      due: card.props.due,
      done: card.props.done,
    })),
  };
}

function isCard(object: BoardObject): object is BoardObject & ObjectOf<'card'> {
  return object.kind === 'card';
}
