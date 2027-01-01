import { hasPages, pagesIn, type BoardList } from './board-list';
import { isEntryOf, readListPlace, withListPlace, type ListPlace } from './list-place';

/** The board itself moves to the front with the visit, while those around it stay together. */
function neighbourOf(visited: string): ListPlace['neighbour'] {
  for (const entry of document.querySelectorAll<HTMLElement>('li[data-board]')) {
    const board = entry.dataset['board'] ?? visited;
    const { top } = entry.getBoundingClientRect();
    if (board !== visited && top >= 0 && top < globalThis.innerHeight) return { board, top };
  }
  return null;
}

/** Entries out of sight only have an estimated height, so the same distance can be another place. */
function returnTo({ top, neighbour }: ListPlace): void {
  const entry = document.querySelector(`li[data-board="${CSS.escape(neighbour?.board ?? '')}"]`);
  if (neighbour === null || entry === null) globalThis.scrollTo(0, top);
  else globalThis.scrollBy(0, entry.getBoundingClientRect().top - neighbour.top);
}

/** Where the person left the list, if they have come back to it. */
export function keptListPlace(): ListPlace | null {
  return readListPlace(globalThis.history.state);
}

/** Keeps the place in the list for a visit to a board, and returns there once the list is shown. */
export function useListPlace(
  list: () => BoardList,
  kept: ListPlace | null,
  isShown: () => boolean,
): void {
  function keep(place: ListPlace | null): void {
    globalThis.history.replaceState(withListPlace(globalThis.history.state, place), '');
  }

  onBeforeRouteLeave((to, from) => {
    if (!isEntryOf(globalThis.history.state, from.fullPath)) return;
    const isVisit = to.path.startsWith('/boards/');
    const neighbour = neighbourOf(String(to.params['id']));
    keep(isVisit ? { pages: pagesIn(list()), top: globalThis.scrollY, neighbour } : null);
  });

  if (kept === null) return;
  const stop = watch(
    () => isShown() && hasPages(list(), kept.pages),
    () => {
      // A later reload begins at the top.
      keep(null);
      returnTo(kept);
      // Once the entries in sight are drawn, they have their real height.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          returnTo(kept);
        });
      });
    },
    { once: true, flush: 'post' },
  );
  // With another choice, it is another list.
  onBeforeRouteUpdate((_to, from) => {
    stop();
    if (isEntryOf(globalThis.history.state, from.fullPath)) keep(null);
  });
}
