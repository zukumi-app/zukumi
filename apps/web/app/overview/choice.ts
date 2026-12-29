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

export const boardLayouts = ['list', 'tiles'] as const;
export type BoardLayout = Exclude<Preferences['overviewLayout'], 'automatic'>;

/** What the person has chosen counts. Otherwise the number of boards decides. */
export function layoutFor(wanted: Preferences['overviewLayout'], isVast: boolean): BoardLayout {
  if (wanted !== 'automatic') return wanted;
  return isVast ? 'list' : 'tiles';
}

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

export const usualChoice: BoardChoice = { show: 'all', sort: 'name', text: '' };

export function isUsual({ show, sort, text }: BoardChoice): boolean {
  return show === usualChoice.show && sort === usualChoice.sort && text === usualChoice.text;
}

/** Whether the choice leaves out boards. */
export function isNarrowed({ show, text }: BoardChoice): boolean {
  return show !== 'all' || text !== '';
}
