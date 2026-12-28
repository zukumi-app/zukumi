import type { Operation } from '../operations.ts';
import { plainText } from '../rich-text.ts';
import { createSimulation, type BoardSimulation, type SimulatedPerson } from '../testing.ts';
import { alice, bob, createNote, idSource, person, testId } from './factories.ts';
import { Tab } from './tab.ts';
import { insertText } from './typing.ts';

export const note = testId(1);

export interface Meeting {
  board: BoardSimulation;
  a: Tab;
  b: Tab;
  open: (who: SimulatedPerson, instance: number) => Tab;
}

/** Two people on different instances with one note in front of them. */
export function meeting(): Meeting {
  const newId = idSource();
  const now = (): number => 0;
  const board = createSimulation({ now, newId });
  const open = (who: SimulatedPerson, instance: number): Tab => {
    const tab = new Tab({ board, person: who, now, newId });
    tab.connect(instance);
    return tab;
  };
  const a = open(person({ account: alice }), 0);
  const b = open(person({ account: bob }), 1);
  a.perform([createNote(note)]);
  exchange(board, a, b);
  return { board, a, b, open };
}

export function exchange(board: BoardSimulation, ...tabs: Tab[]): void {
  for (let isMoving = true; isMoving;) {
    const isSending = tabs.map((tab) => tab.connection?.deliverToServer() ?? false);
    for (const instance of [0, 1]) board.synchronise(instance);
    const isReceiving = tabs.map((tab) => tab.receive());
    isMoving = [...isSending, ...isReceiving].includes(true);
  }
}

export function setX(x: number): Operation[] {
  return [{ op: 'set', object: note, props: { x } }];
}

export function xOf(tab: Tab): number | undefined {
  return tab.client.get(note)?.props.x;
}

export function textOf(tab: Tab): string {
  const text = tab.client.get(note)?.texts['text'];
  return text === undefined ? '' : plainText(text.content);
}

export function overruledOf({ settled }: Tab): unknown[] {
  return settled.flatMap(({ result }) => (result.status === 'accepted' ? result.overruled : []));
}

export function type(tab: Tab, text: string): void {
  tab.edit(note, (fragment) => {
    insertText(fragment, text);
  });
}
