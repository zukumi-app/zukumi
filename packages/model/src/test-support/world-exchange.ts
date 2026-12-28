import type { BoardSimulation } from '../testing.ts';
import type { Tab } from './tab.ts';
import { instances } from './world-commands.ts';

/** Delivers in both directions until the connection is silent. */
export function exchange(actor: Tab): void {
  while (actor.connection?.deliverToServer() === true || actor.receive());
}

export function exchangeAll(board: BoardSimulation, tabs: readonly Tab[]): void {
  for (const [index, each] of tabs.entries()) {
    if (each.connection === null) each.connect(index % instances);
  }
  let isMoving = true;
  while (isMoving) {
    const isSending = tabs.map((each) => each.connection?.deliverToServer() ?? false);
    for (let index = 0; index < instances; index += 1) board.synchronise(index);
    const isReceiving = tabs.map((each) => each.receive());
    isMoving = [...isSending, ...isReceiving].includes(true);
  }
}
