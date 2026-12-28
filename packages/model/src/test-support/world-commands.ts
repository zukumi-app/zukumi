import * as fc from 'fast-check';

export const instances = 2;
/** Three people, two of them with two tabs. */
export const owners = [0, 0, 1, 1, 2];

const tab = fc.nat(owners.length - 1);
const pick = fc.nat(1_000);
const instance = fc.nat(instances - 1);
/** What can happen on a board, the usual things more often. */
export const anyCommand = fc.oneof(
  { weight: 1, arbitrary: fc.record({ do: fc.constant('create'), tab, pick }) },
  { weight: 5, arbitrary: fc.record({ do: fc.constant('move'), tab, pick }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('move in turn'), tab, other: tab, pick }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('colour'), tab, pick, value: pick }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('delete'), tab, pick }) },
  {
    weight: 3,
    arbitrary: fc.record({ do: fc.constant('delete and undo'), tab, pick, wait: fc.boolean() }),
  },
  { weight: 5, arbitrary: fc.record({ do: fc.constant('undo'), tab }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('redo'), tab }) },
  { weight: 5, arbitrary: fc.record({ do: fc.constant('type'), tab, pick, value: pick }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('erase'), tab, pick, value: pick }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('paragraph'), tab, pick, value: pick }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('close editor'), tab, pick }) },
  { weight: 8, arbitrary: fc.record({ do: fc.constant('to server'), tab }) },
  { weight: 10, arbitrary: fc.record({ do: fc.constant('to browser'), tab }) },
  { weight: 6, arbitrary: fc.record({ do: fc.constant('synchronise'), instance }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('lose connection'), tab }) },
  { weight: 4, arbitrary: fc.record({ do: fc.constant('connect'), tab, instance }) },
  { weight: 6, arbitrary: fc.record({ do: fc.constant('exchange'), tab, instance }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('reload'), tab }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('restart'), instance }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('right'), tab, edit: fc.boolean() }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('create frame'), tab }) },
  {
    weight: 2,
    arbitrary: fc.record({ do: fc.constant('connect objects'), tab, pick, value: pick }),
  },
  { weight: 5, arbitrary: fc.record({ do: fc.constant('put into'), tab, pick, value: pick }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('swap frames'), tab, pick }) },
  { weight: 5, arbitrary: fc.record({ do: fc.constant('convert'), tab, pick }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('resize'), tab, pick, value: pick }) },
  { weight: 3, arbitrary: fc.record({ do: fc.constant('crowd'), tab, pick, value: pick }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('create table'), tab }) },
  { weight: 5, arbitrary: fc.record({ do: fc.constant('add or remove'), tab, value: pick }) },
  { weight: 4, arbitrary: fc.record({ do: fc.constant('fill cell'), tab, value: pick }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('draw'), tab }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('split line'), tab, pick }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('create topic'), tab }) },
  { weight: 3, arbitrary: fc.record({ do: fc.constant('hang topic'), tab, pick, value: pick }) },
);
export type Command = typeof anyCommand extends fc.Arbitrary<infer T> ? T : never;
