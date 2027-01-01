import { randomUUID } from 'node:crypto';
import { kinds, type Id, type Operation } from '@zukumi/model';
import { expect, it } from 'vitest';
import { transaction } from './support/changes.ts';
import type { LiveConnection } from './support/live.ts';
import { accountOf, type Person } from './support/server.ts';
import { notificationsOf } from './support/talk.ts';
import { aylin, endIncognito, jonas, prepareTests, shownRound } from './incognito-setup.ts';

prepareTests();

/** As a browser sends it that was offline until the round was over. */
async function sendLate(
  connection: LiveConnection,
  unnamedBy: Id,
  ...operations: Operation[]
): Promise<void> {
  const made = { ...transaction(...operations), unnamedBy };
  connection.send({ type: 'transactions', transactions: [made] });
  const { results } = await connection.next('results', (message) =>
    message.results.some((result) => result.transaction === made.id),
  );
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('It was refused');
}

type Way = (person: Id) => Record<string, unknown>;
/** Who is in charge alone, and the entry of one person among several. */
const ways: [name: string, inCharge: Way][] = [
  ['alone', (id: Id) => ({ assignee: id })],
  ['among others', (id: Id) => ({ [`assignees/${id}`]: { rank: 'V00000' } })],
];

function shapeFor(person: Person, inCharge: Way): readonly [Operation, Operation] {
  const object = randomUUID();
  const props = { ...kinds.shape.defaults(), x: 0, y: 0, order: 'V00000' };
  return [
    { op: 'create', object, kind: 'shape', props },
    { op: 'set', object, props: inCharge(accountOf(person)) },
  ];
}

it.each(ways)(
  'WRK-04 AK15, OBJ-09 AK2: with something given to somebody %s during a round, but sent after it, should tell them without a name',
  async (_name, inCharge) => {
    const { board, round, writing } = await shownRound({ names: 'anonymous' });
    endIncognito();

    await sendLate(writing, round, ...shapeFor('aylin', inCharge));

    const { items } = await notificationsOf(aylin);
    const about = items.filter((item) => item.board.id === board);
    expect(about).toMatchObject([{ kind: 'assigned', by: null }]);
    expect(JSON.stringify(about)).not.toContain(accountOf('jonas'));
  },
);

it.each(ways)(
  'OBJ-09 AK2: with something taken for oneself %s during a round, but sent after it, should tell nobody',
  async (_name, inCharge) => {
    const { board, round, writing } = await shownRound({ names: 'anonymous' });
    endIncognito();

    await sendLate(writing, round, ...shapeFor('jonas', inCharge));

    const { items } = await notificationsOf(jonas);
    expect(items.filter((item) => item.board.id === board)).toEqual([]);
  },
);
