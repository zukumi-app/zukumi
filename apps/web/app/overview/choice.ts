import {
  boardFilterSchema,
  boardOrderSchema,
  type BoardFilter,
  type BoardOrder,
  type Preferences,
} from '@zukumi/model/service';

export const boardFilters = boardFilterSchema.options;
export const boardOrders = boardOrderSchema.options;

/** The server refuses longer texts. */
export const longestText = 200;

export type BoardLayout = Preferences['overviewLayout'];

/** Which boards of a long list are shown, and in which order. */
export interface BoardChoice {
  readonly show: BoardFilter;
  readonly sort: BoardOrder;
  /** Part of the name, empty for all names. */
  readonly text: string;
}

/** The address keeps the choice, so that it is still there after a visit to a board. */
export function readChoice(query: Readonly<Record<string, unknown>>): BoardChoice {
  return {
    show: boardFilters.find((filter) => filter === query['show']) ?? 'all',
    sort: boardOrders.find((order) => order === query['sort']) ?? 'name',
    text:
      typeof query['text'] === 'string' ? query['text'].trim().slice(0, longestText).trim() : '',
  };
}

/** The part of the address that says something else than usual. `undefined` leaves it out. */
export function writeChoice({ show, sort, text }: BoardChoice): Record<string, string | undefined> {
  return {
    show: show === 'all' ? undefined : show,
    sort: sort === 'name' ? undefined : sort,
    text: text === '' ? undefined : text,
  };
}

/** Whether the choice leaves out boards. */
export function isNarrowed({ show, text }: BoardChoice): boolean {
  return show !== 'all' || text !== '';
}
