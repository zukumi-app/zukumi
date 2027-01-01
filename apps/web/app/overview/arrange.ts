import type { Boards } from './board-list';

/** With more boards than this, small pictures make the way too long. */
export const mostTiles = 50;

/** The only board stands above already. While boards are picked, the list holds the way out of that. */
export function needsList(visited: Boards, isLatestAbove: boolean, isPicking: boolean): boolean {
  return isPicking || !isLatestAbove || visited.length !== 1;
}

/** The board opened last, leaving out those nobody has put anything on. The one visited last comes first. */
export function latestOf(visited: Boards): Boards[number] | undefined {
  return visited.find(({ visitedAt, isUntouched }) => visitedAt !== null && !isUntouched);
}
