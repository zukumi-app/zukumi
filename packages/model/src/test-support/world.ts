import fc from 'fast-check';
import { type Id } from '../base.ts';
import { paperColors } from '../colors.ts';
import { convertible, isConvertible } from '../convert.ts';
import { type ConnectorEnd } from '../kinds/connector.ts';
import { kinds, type ObjectKind } from '../kinds/index.ts';
import { withContent } from '../layers.ts';
import { textOf } from '../object-changes.ts';
import { propsOf, type BoardObject } from '../objects.ts';
import { type CreateOperation, type Operation } from '../operations.ts';
import { orderBetween } from '../order.ts';
import { deleteOperations } from '../references.ts';
import { createSimulation, type BoardSimulation } from '../testing.ts';
import { textUpdateFrom } from '../text/index.ts';
import { createNote, idSource, person, richText, testId } from './factories.ts';
import { Tab } from './tab.ts';
import { addParagraph, eraseText, insertText } from './typing.ts';

const seed = 20_261_223;
const instances = 2;
/** Three people, two of them with two tabs. */
const owners = [0, 0, 1, 1, 2];

const tab = fc.nat(owners.length - 1);
const pick = fc.nat(1_000);
const instance = fc.nat(instances - 1);
const command = fc.oneof(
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
type Command = typeof command extends fc.Arbitrary<infer T> ? T : never;

/** Everything that happened, for the checks at the end. */
export interface World {
  board: BoardSimulation;
  tabs: Tab[];
  erased: Set<string>;
}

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
  const freshCharacter = (): string => String.fromCodePoint((nextCharacter += 1));
  // No place comes twice, so that a value tells who has written it.
  let nextPlace = 10_000;
  const freshPlace = (): number => (nextPlace += 1);
  // Few objects from the start, so that people meet often.
  for (const each of tabs.slice(0, 2)) each.perform([createNote(newId(), { x: freshPlace() })]);
  bringTogether(world);
  for (const each of commands) run(world, each, { newId, freshCharacter, freshPlace });
  bringTogether(world);
  return world;
}

interface Sources {
  newId: () => Id;
  freshCharacter: () => string;
  freshPlace: () => number;
}

function run(
  { board, tabs, erased }: World,
  command: Command,
  { newId, freshCharacter, freshPlace }: Sources,
): void {
  if (command.do === 'synchronise') {
    board.synchronise(command.instance);
    return;
  }
  if (command.do === 'restart') {
    board.restart(command.instance);
    // A failed instance takes its connections along.
    for (const each of tabs) if (each.connection?.isOpen === false) each.loseConnection();
    return;
  }
  const actor = tabs[command.tab];
  if (actor === undefined) throw new Error('There is no such tab');
  switch (command.do) {
    case 'create':
      actor.perform([createNote(newId(), { x: freshPlace(), order: orderBetween(null, null) })]);
      break;
    case 'move':
      onObject(actor, command.pick, (object) => {
        actor.perform([moveTo(actor, object, freshPlace())]);
      });
      break;
    case 'move in turn': {
      const other = tabs[command.other] ?? actor;
      onObject(actor, command.pick, (object) => {
        for (const each of [actor, other, actor]) {
          if (each.client.get(object) === undefined) continue;
          each.perform([moveTo(each, object, freshPlace())]);
          exchangeAll(board, [actor, other]);
        }
      });
      break;
    }
    case 'colour':
      onObject(actor, command.pick, (object) => {
        const color = paperColors[command.value % paperColors.length];
        const { kind } = actor.client.get(object) ?? {};
        const props = kind === 'note' || kind === 'card' ? { color } : { fill: color };
        const hasPaper = kind === 'frame' || (kind !== undefined && isConvertible(kind));
        if (hasPaper) actor.perform([{ op: 'set', object, props }]);
      });
      break;
    case 'delete':
      onObject(actor, command.pick, (object) => {
        actor.perform(deleteOperations(new Set([object]), actor.client));
      });
      break;
    case 'delete and undo':
      onObject(actor, command.pick, (object) => {
        actor.perform(deleteOperations(new Set([object]), actor.client));
        if (command.wait) exchange(actor);
        actor.undo();
      });
      break;
    case 'undo':
      actor.undo();
      break;
    case 'redo':
      actor.redo();
      break;
    case 'type':
      onObject(actor, command.pick, (object) => {
        const place = { paragraph: command.value, offset: command.value % 7 };
        actor.edit(object, (fragment) => {
          insertText(fragment, freshCharacter(), place);
        });
      });
      break;
    case 'erase':
      onObject(actor, command.pick, (object) => {
        const place = { paragraph: command.value, offset: command.value % 5 };
        actor.edit(object, (fragment) => {
          erased.add(eraseText(fragment, place));
        });
      });
      break;
    case 'paragraph':
      onObject(actor, command.pick, (object) => {
        actor.edit(object, (fragment) => {
          addParagraph(fragment, command.value % 3);
        });
      });
      break;
    case 'close editor':
      onObject(actor, command.pick, (object) => {
        actor.closeEditor(object);
      });
      break;
    case 'to server':
      while (actor.connection?.deliverToServer());
      break;
    case 'to browser':
      while (actor.receive());
      break;
    case 'lose connection':
      actor.loseConnection();
      break;
    case 'connect':
      actor.connect(command.instance);
      break;
    case 'exchange':
      if (actor.connection === null) actor.connect(command.instance);
      exchange(actor);
      break;
    case 'reload':
      actor.reload();
      break;
    case 'right':
      board.changeRight(testId((owners[command.tab] ?? 0) + 1), command.edit ? 'edit' : 'view');
      break;
    case 'create frame':
      actor.perform([createKind('frame', newId())]);
      break;
    case 'connect objects':
      onObject(actor, command.pick, (start) => {
        onObject(actor, command.value, (end) => {
          if (![start, end].every((id) => isConnectable(actor, id))) return;
          actor.perform([connect(newId(), start, end)]);
        });
      });
      break;
    case 'put into':
      onObject(actor, command.pick, (object) => {
        const own = withContent([object], actor.client);
        const holders = [null, ...framesOf(actor).filter((id) => !own.has(id))];
        const parent = holders[command.value % holders.length] ?? null;
        actor.perform([{ op: 'set', object, props: { parent } }]);
      });
      break;
    case 'swap frames': {
      const inner = framesOf(actor).find((id) => holderOf(actor, id) !== null);
      const outer = inner === undefined ? null : holderOf(actor, inner);
      if (inner === undefined || outer === null) break;
      actor.perform([
        { op: 'set', object: outer, props: { parent: inner } },
        { op: 'set', object: inner, props: { parent: null } },
      ]);
      break;
    }
    case 'convert':
      onObject(actor, command.pick, (object) => {
        const { kind } = actor.client.get(object) ?? {};
        if (kind === undefined || !isConvertible(kind)) return;
        const next = convertible[(convertible.indexOf(kind) + 1) % convertible.length] ?? kind;
        actor.perform([{ op: 'convert', object, kind: next }]);
      });
      break;
    case 'resize':
      onObject(actor, command.pick, (object) => {
        if (actor.client.get(object)?.kind !== 'shape') return;
        actor.perform([{ op: 'set', object, props: { width: 60 + command.value } }]);
      });
      break;
    case 'crowd':
      onObject(actor, command.pick, (object) => {
        const order = actor.client.get(object)?.props.order ?? 'V00000';
        const isEqual = command.value % 2 === 0;
        const longer = `${order.padEnd(6 + (command.value % 57), '0')}1`;
        actor.perform([createNote(newId(), { order: isEqual ? order : longer.slice(0, 64) })]);
      });
      break;
    case 'create table':
      actor.perform([createKind('table', newId())]);
      break;
    case 'add or remove':
      onKind(actor, 'table', command.value, (table) => {
        const name = entries[command.value % entries.length] ?? '';
        const rank = orderBetween(null, null);
        const size = name.startsWith('rows') ? { height: 48 } : { width: 160 };
        const isThere = (propsOf(table)[name] ?? null) !== null;
        const props = { [name]: isThere ? null : { rank, ...size } };
        actor.perform([{ op: 'set', object: table.id, props }]);
      });
      break;
    case 'fill cell':
      onKind(actor, 'table', command.value, (table) => {
        const [row, column] = [`cell/${testId(0x901)}`, testId(0x911 + (command.value % 2))];
        const field = `${row}/${column}`;
        const text = textOf(table, field);
        if (text === undefined) return;
        const content = richText(`cell ${String(freshPlace())}`);
        const { generation } = text;
        const update = textUpdateFrom(content, text);
        const operation: Operation = { op: 'text', object: table.id, field, generation, update };
        actor.submit([operation], [{ object: table.id, field, content }]);
      });
      break;
    case 'draw':
      actor.perform([createKind('stroke', newId())]);
      break;
    case 'split line':
      onKind(actor, 'stroke', command.pick, ({ id }) => {
        const pieces = [newId(), newId()].map((piece) => createKind('stroke', piece));
        actor.perform([{ op: 'delete', object: id }, ...pieces], [id]);
      });
      break;
    case 'create topic':
      actor.perform([createKind('mindmap_node', newId())]);
      break;
    case 'hang topic':
      onKind(actor, 'mindmap_node', command.pick, ({ id }) => {
        const topics = visibleObjects(actor).filter(({ kind }) => kind === 'mindmap_node');
        const branch = topics[command.value % topics.length]?.id ?? null;
        actor.perform([
          { op: 'set', object: id, props: { branch: branch === id ? null : branch } },
        ]);
      });
      break;
  }
}

/** Delivers in both directions until the connection is silent. */
function exchange(actor: Tab): void {
  while (actor.connection?.deliverToServer() || actor.receive());
}

function moveTo(actor: Tab, object: Id, x: number): Operation {
  const isLine = actor.client.get(object)?.kind === 'connector';
  const start: ConnectorEnd = { object: null, anchor: null, x, y: 0 };
  return { op: 'set', object, props: isLine ? { start } : { x } };
}

/** Few of them, so that people add and remove the same ones. */
const entries = [
  `rows/${testId(0x901)}`,
  `rows/${testId(0x902)}`,
  `columns/${testId(0x911)}`,
  `columns/${testId(0x912)}`,
];

function createKind(
  kind: 'frame' | 'table' | 'stroke' | 'mindmap_node',
  object: Id,
): CreateOperation {
  const props = { ...kinds[kind].defaults(), x: 0, y: 0, order: orderBetween(null, null) };
  // Kind and properties belong together, which the compiler cannot follow.
  return { op: 'create', object, kind, props } as CreateOperation;
}

function onKind(
  actor: Tab,
  kind: ObjectKind,
  number: number,
  act: (object: BoardObject) => void,
): void {
  const found = visibleObjects(actor).filter((object) => object.kind === kind);
  const object = found[number % Math.max(found.length, 1)];
  if (object !== undefined) act(object);
}

function connect(object: Id, start: Id, end: Id): CreateOperation {
  const to = (id: Id): ConnectorEnd => ({ object: id, anchor: null, x: 0, y: 0 });
  const place = { x: 0, y: 0, order: orderBetween(null, null) } as const;
  const props = { ...kinds.connector.defaults(), ...place, start: to(start), end: to(end) };
  return { op: 'create', object, kind: 'connector', props };
}

function framesOf({ client }: Tab): Id[] {
  return [...client.ids()].filter((id) => client.get(id)?.kind === 'frame');
}

function holderOf({ client }: Tab, id: Id): Id | null {
  return client.get(id)?.props.parent ?? null;
}

function isConnectable({ client }: Tab, id: Id): boolean {
  const object = client.get(id);
  return object !== undefined && kinds[object.kind].abilities.connectable;
}

function onObject(actor: Tab, number: number, act: (object: Id) => void): void {
  const ids = [...actor.client.ids()];
  const id = ids[number % Math.max(ids.length, 1)];
  if (id !== undefined) act(id);
}

/** The network recovers and everything still waiting arrives. */
function bringTogether({ board, tabs }: World): void {
  exchangeAll(board, tabs);
}

function exchangeAll(board: BoardSimulation, tabs: readonly Tab[]): void {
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
  return new Map([...objects].map((object): [Id, unknown] => [object.id, seen(object)]).sort());
}

export function visibleObjects({ client }: Tab): BoardObject[] {
  return [...client.ids()].flatMap((id) => client.get(id) ?? []);
}

/** Checks a rule after any course of events. */
export function holds(check: (world: World) => void, numRuns = 250): void {
  fc.assert(
    fc.property(fc.array(command, { minLength: 1, maxLength: 120, size: 'max' }), (commands) => {
      check(play(commands));
    }),
    { seed, numRuns },
  );
}
