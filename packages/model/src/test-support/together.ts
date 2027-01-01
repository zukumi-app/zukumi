import type { Id } from '../base.ts';
import type { BoardObject } from '../objects.ts';
import type { Operation } from '../operations.ts';
import { createSimulation } from '../testing.ts';
import { alice, bob, idSource, person } from './factories.ts';
import { Tab } from './tab.ts';

/** Two people with the same board open. Every step reaches both at once. */
export function together(...operations: Operation[]): {
  mine: Tab;
  theirs: Tab;
  after: (act: () => void) => void;
  seen: (id: Id) => BoardObject | undefined;
} {
  const options = { newId: idSource(), now: () => 0 };
  const board = createSimulation(options);
  const open = (account: Id): Tab => {
    const tab = new Tab({ board, person: person({ account }), ...options });
    tab.connect(0);
    return tab;
  };
  const [mine, theirs] = [open(alice), open(bob)];
  const deliver = (tab: Tab): boolean =>
    (tab.connection?.deliverToServer() ?? false) || tab.receive();
  const after = (act: () => void): void => {
    act();
    while ([mine, theirs].some(deliver));
  };
  after(() => {
    mine.submit(operations);
  });
  return { mine, theirs, after, seen: (id) => board.state.objects.get(id) };
}
