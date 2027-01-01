/** What goes over as a whole, and a list that may be long and therefore goes in parts. */
export interface Parcel<Content, Item> {
  readonly content: Content;
  readonly items: readonly Item[];
}

/** One kind of work, by the types of what it takes and gives. */
interface Job {
  readonly takes: unknown;
  readonly takesItem: unknown;
  readonly gives: unknown;
  readonly givesItem: unknown;
}
export type Jobs<All> = { readonly [Name in keyof All]: Job };

export type Taken<Work extends Job> = Parcel<Work['takes'], Work['takesItem']>;
export type Given<Work extends Job> = Parcel<Work['gives'], Work['givesItem']>;

/** Does the work, in a worker or on the page. Reports how much is done, from 0 to 1. */
export type Handlers<All extends Jobs<All>> = {
  readonly [Name in keyof All]: (
    taken: Taken<All[Name]>,
    report: (share: number) => void,
  ) => Given<All[Name]> | Promise<Given<All[Name]>>;
};

interface ItemsMessage<Item> {
  readonly type: 'items';
  readonly items: readonly Item[];
}

/** The work begins with the content, which comes last. */
export type Order<Name, Work extends Job> =
  | ItemsMessage<Work['takesItem']>
  | { readonly type: 'content'; readonly name: Name; readonly content: Work['takes'] };

export type Answer<Work extends Job> =
  | { readonly type: 'ready' }
  | { readonly type: 'progress'; readonly share: number }
  | ItemsMessage<Work['givesItem']>
  | { readonly type: 'content'; readonly content: Work['gives'] }
  | { readonly type: 'failed'; readonly error: Error };

/** Takes a few milliseconds to hand over, even with large objects. */
const ITEMS_AT_ONCE = 250;

/** Nobody has to go through a list to know that it is too long. */
export function isBatch(items: unknown): boolean {
  return Array.isArray(items) && items.length <= ITEMS_AT_ONCE;
}

/** From nothing to all of the work. */
export function isShare(share: unknown): boolean {
  return typeof share === 'number' && share >= 0 && share <= 1;
}

export function* batchesOf<Item>(items: readonly Item[]): Generator<readonly Item[]> {
  for (let start = 0; start < items.length; start += ITEMS_AT_ONCE) {
    yield items.slice(start, start + ITEMS_AT_ONCE);
  }
}
