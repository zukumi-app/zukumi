import { copiesOf } from '../clipboard/copies';
import { endingAt, nextObject, wayToEnd, type NextChoice } from './next-object';
import type { ConnectingSurroundings, Offer } from './use-connecting';

/** Object and connector are one step. */
export function addNext(
  { desk, templates, write }: ConnectingSurroundings,
  choice: NextChoice,
  { from: start, connector }: Offer,
): void {
  const board = desk();
  const view = board?.session?.view;
  const from = view?.get(start);
  if (board === null || view === undefined || from === undefined) return;
  const next = nextObject(choice, from, templates());
  const { operations, select } = copiesOf([next], {
    view,
    by: wayToEnd(next, connector),
    above: connector.props.order,
    newId: () => crypto.randomUUID(),
    heightOf: (object) => board.engine.sizeOf(object).height,
  });
  const [object] = select;
  if (object === undefined) return;
  board.perform([...operations, endingAt(connector, object)], [object]);
  const created = view.get(object);
  if (created === undefined) return;
  write({ type: 'write', object: created, field: 'text', draft: false, caret: 'end' });
}
