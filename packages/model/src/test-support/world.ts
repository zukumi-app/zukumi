import * as fc from 'fast-check';
import type { Id } from '../base.ts';
import type { BoardObject } from '../objects.ts';
import { createSimulation } from '../testing.ts';
import { createNote, idSource, person, testId } from './factories.ts';
import { Tab } from './tab.ts';
import { anyCommand, instances, owners, type Command } from './world-commands.ts';
import { exchangeAll } from './world-exchange.ts';
import { run, type World } from './world-steps.ts';

export { visibleObjects } from './world-objects.ts';
export type { World } from './world-steps.ts';

const seed = 20_261_223;

export function play(commands: readonly Command[]): World {
  const newId = idSource();
  const now = (): number => 0;
  const board = createSimulation({ now, newId, instances });
  const tabs = owners.map(
    (owner) => new Tab({ board, person: person({ account: testId(owner + 1) }), now, newId }),
  );
  const world = { board, tabs, erased: new Set<string>() };
  for (const [index, each] of tabs.entries()) each.connect(index % instances);

  let nextCharacter = 0x4e00;
  const freshCharacter = (): string => {
    nextCharacter += 1;
    return String.fromCodePoint(nextCharacter);
  };
  // No place comes twice, so that a value tells who has written it.
  let nextPlace = 10_000;
  const freshPlace = (): number => {
    nextPlace += 1;
    return nextPlace;
  };
  // Few objects from the start, so that people meet often.
  for (const each of tabs.slice(0, 2)) each.perform([createNote(newId(), { x: freshPlace() })]);
  bringTogether(world);
  for (const each of commands) run(world, each, { newId, freshCharacter, freshPlace });
  bringTogether(world);
  return world;
}

/** The network recovers and everything still waiting arrives. */
function bringTogether({ board, tabs }: World): void {
  exchangeAll(board, tabs);
}

/** What people see of an object, without the bytes of Yjs. */
function seen({ texts, ...object }: BoardObject): unknown {
  const contents = Object.entries(texts).map(([name, { generation, content }]) => [
    name,
    generation,
    content,
  ]);
  return { ...object, contents };
}

export function byId(objects: Iterable<BoardObject>): Map<Id, unknown> {
  return new Map(
    [...objects]
      .map((object): [Id, unknown] => [object.id, seen(object)])
      .sort(([a], [b]) => {
        if (a === b) return 0;
        return a < b ? -1 : 1;
      }),
  );
}

/** Checks a rule after any course of events. */
export async function holds(check: (world: World) => void, numRuns = 250): Promise<void> {
  await fc.assert(
    fc.property(fc.array(anyCommand, { minLength: 1, maxLength: 120, size: 'max' }), (commands) => {
      check(play(commands));
    }),
    { seed, numRuns },
  );
}
