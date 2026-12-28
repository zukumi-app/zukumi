import type { Id } from '../base.ts';
import { paperColors } from '../colors.ts';
import { convertible, isConvertible } from '../convert.ts';
import { withContent } from '../layers.ts';
import { textOf } from '../object-changes.ts';
import { propsOf } from '../objects.ts';
import type { Operation } from '../operations.ts';
import { orderBetween } from '../order.ts';
import { deleteOperations } from '../references.ts';
import type { BoardSimulation } from '../testing.ts';
import { textUpdateFrom } from '../text/index.ts';
import { createNote, richText, testId } from './factories.ts';
import type { Tab } from './tab.ts';
import { addParagraph, eraseText, insertText } from './typing.ts';
import { owners, type Command } from './world-commands.ts';
import { exchange, exchangeAll } from './world-exchange.ts';
import {
  connect,
  createKind,
  framesOf,
  holderOf,
  isConnectable,
  moveTo,
  onKind,
  onObject,
  visibleObjects,
} from './world-objects.ts';

/** Everything that happened, for the checks at the end. */
export interface World {
  board: BoardSimulation;
  tabs: Tab[];
  erased: Set<string>;
}

export interface Sources {
  newId: () => Id;
  freshCharacter: () => string;
  freshPlace: () => number;
}

interface Scene extends World, Sources {
  /** The tab somebody does it in. */
  actor: Tab;
}

type TabCommand = Exclude<Command, { do: 'synchronise' | 'restart' }>;
type CommandByName = { [Each in TabCommand as Each['do']]: Each };
type Steps = {
  [Name in keyof CommandByName]: (scene: Scene, command: CommandByName[Name]) => void;
};

/** Few of them, so that people add and remove the same ones. */
const entries = [
  `rows/${testId(0x901)}`,
  `rows/${testId(0x902)}`,
  `columns/${testId(0x911)}`,
  `columns/${testId(0x912)}`,
];

const steps: Steps = {
  create: ({ actor, newId, freshPlace }) => {
    actor.perform([createNote(newId(), { x: freshPlace(), order: orderBetween(null, null) })]);
  },
  move: ({ actor, freshPlace }, { pick }) => {
    onObject(actor, pick, (object) => {
      actor.perform([moveTo(actor, object, freshPlace())]);
    });
  },
  'move in turn': ({ board, tabs, actor, freshPlace }, command) => {
    const other = tabs[command.other] ?? actor;
    onObject(actor, command.pick, (object) => {
      for (const each of [actor, other, actor]) {
        if (each.client.get(object) === undefined) continue;
        each.perform([moveTo(each, object, freshPlace())]);
        exchangeAll(board, [actor, other]);
      }
    });
  },
  colour: ({ actor }, { pick, value }) => {
    onObject(actor, pick, (object) => {
      const color = paperColors[value % paperColors.length];
      const { kind } = actor.client.get(object) ?? {};
      const props = kind === 'note' || kind === 'card' ? { color } : { fill: color };
      const hasPaper = kind === 'frame' || (kind !== undefined && isConvertible(kind));
      if (hasPaper) actor.perform([{ op: 'set', object, props }]);
    });
  },
  delete: ({ actor }, { pick }) => {
    onObject(actor, pick, (object) => {
      actor.perform(deleteOperations(new Set([object]), actor.client));
    });
  },
  'delete and undo': ({ actor }, { pick, wait }) => {
    onObject(actor, pick, (object) => {
      actor.perform(deleteOperations(new Set([object]), actor.client));
      if (wait) exchange(actor);
      actor.undo();
    });
  },
  undo: ({ actor }) => {
    actor.undo();
  },
  redo: ({ actor }) => {
    actor.redo();
  },
  type: ({ actor, freshCharacter }, { pick, value }) => {
    onObject(actor, pick, (object) => {
      const place = { paragraph: value, offset: value % 7 };
      actor.edit(object, (fragment) => {
        insertText(fragment, freshCharacter(), place);
      });
    });
  },
  erase: ({ actor, erased }, { pick, value }) => {
    onObject(actor, pick, (object) => {
      const place = { paragraph: value, offset: value % 5 };
      actor.edit(object, (fragment) => {
        erased.add(eraseText(fragment, place));
      });
    });
  },
  paragraph: ({ actor }, { pick, value }) => {
    onObject(actor, pick, (object) => {
      actor.edit(object, (fragment) => {
        addParagraph(fragment, value % 3);
      });
    });
  },
  'close editor': ({ actor }, { pick }) => {
    onObject(actor, pick, (object) => {
      actor.closeEditor(object);
    });
  },
  'to server': ({ actor }) => {
    while (actor.connection?.deliverToServer() === true);
  },
  'to browser': ({ actor }) => {
    while (actor.receive());
  },
  'lose connection': ({ actor }) => {
    actor.loseConnection();
  },
  connect: ({ actor }, { instance }) => {
    actor.connect(instance);
  },
  exchange: ({ actor }, { instance }) => {
    if (actor.connection === null) actor.connect(instance);
    exchange(actor);
  },
  reload: ({ actor }) => {
    actor.reload();
  },
  right: ({ board }, command) => {
    board.changeRight(testId((owners[command.tab] ?? 0) + 1), command.edit ? 'edit' : 'view');
  },
  'create frame': ({ actor, newId }) => {
    actor.perform([createKind('frame', newId())]);
  },
  'connect objects': ({ actor, newId }, { pick, value }) => {
    onObject(actor, pick, (start) => {
      onObject(actor, value, (end) => {
        if (![start, end].every((id) => isConnectable(actor, id))) return;
        actor.perform([connect(newId(), start, end)]);
      });
    });
  },
  'put into': ({ actor }, { pick, value }) => {
    onObject(actor, pick, (object) => {
      const own = withContent([object], actor.client);
      const holders = [null, ...framesOf(actor).filter((id) => !own.has(id))];
      const parent = holders[value % holders.length] ?? null;
      actor.perform([{ op: 'set', object, props: { parent } }]);
    });
  },
  'swap frames': ({ actor }) => {
    const inner = framesOf(actor).find((id) => holderOf(actor, id) !== null);
    const outer = inner === undefined ? null : holderOf(actor, inner);
    if (inner === undefined || outer === null) return;
    actor.perform([
      { op: 'set', object: outer, props: { parent: inner } },
      { op: 'set', object: inner, props: { parent: null } },
    ]);
  },
  convert: ({ actor }, { pick }) => {
    onObject(actor, pick, (object) => {
      const { kind } = actor.client.get(object) ?? {};
      if (kind === undefined || !isConvertible(kind)) return;
      const next = convertible[(convertible.indexOf(kind) + 1) % convertible.length] ?? kind;
      actor.perform([{ op: 'convert', object, kind: next }]);
    });
  },
  resize: ({ actor }, { pick, value }) => {
    onObject(actor, pick, (object) => {
      if (actor.client.get(object)?.kind !== 'shape') return;
      actor.perform([{ op: 'set', object, props: { width: 60 + value } }]);
    });
  },
  crowd: ({ actor, newId }, { pick, value }) => {
    onObject(actor, pick, (object) => {
      const order = actor.client.get(object)?.props.order ?? 'V00000';
      const isEqual = value % 2 === 0;
      const longer = `${order.padEnd(6 + (value % 57), '0')}1`;
      actor.perform([createNote(newId(), { order: isEqual ? order : longer.slice(0, 64) })]);
    });
  },
  'create table': ({ actor, newId }) => {
    actor.perform([createKind('table', newId())]);
  },
  'add or remove': ({ actor }, { value }) => {
    onKind(actor, 'table', value, (table) => {
      const name = entries[value % entries.length] ?? '';
      const rank = orderBetween(null, null);
      const size = name.startsWith('rows') ? { height: 48 } : { width: 160 };
      const isThere = (propsOf(table)[name] ?? null) !== null;
      const props = { [name]: isThere ? null : { rank, ...size } };
      actor.perform([{ op: 'set', object: table.id, props }]);
    });
  },
  'fill cell': ({ actor, freshPlace }, { value }) => {
    onKind(actor, 'table', value, (table) => {
      const [row, column] = [`cell/${testId(0x901)}`, testId(0x911 + (value % 2))];
      const field = `${row}/${column}`;
      const text = textOf(table, field);
      if (text === undefined) return;
      const content = richText(`cell ${String(freshPlace())}`);
      const { generation } = text;
      const update = textUpdateFrom(content, text);
      const operation: Operation = { op: 'text', object: table.id, field, generation, update };
      actor.submit([operation], [{ object: table.id, field, content }]);
    });
  },
  draw: ({ actor, newId }) => {
    actor.perform([createKind('stroke', newId())]);
  },
  'split line': ({ actor, newId }, { pick }) => {
    onKind(actor, 'stroke', pick, ({ id }) => {
      const pieces = [newId(), newId()].map((piece) => createKind('stroke', piece));
      actor.perform([{ op: 'delete', object: id }, ...pieces], [id]);
    });
  },
  'create topic': ({ actor, newId }) => {
    actor.perform([createKind('mindmap_node', newId())]);
  },
  'hang topic': ({ actor }, { pick, value }) => {
    onKind(actor, 'mindmap_node', pick, ({ id }) => {
      const topics = visibleObjects(actor).filter(({ kind }) => kind === 'mindmap_node');
      const branch = topics[value % topics.length]?.id ?? null;
      actor.perform([{ op: 'set', object: id, props: { branch: branch === id ? null : branch } }]);
    });
  },
};

export function run(world: World, command: Command, sources: Sources): void {
  const { board, tabs } = world;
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
  take(command.do, { ...world, ...sources, actor }, command);
}

/** Keeps the link between the name of a command and its content. */
function take<Name extends keyof CommandByName>(
  name: Name,
  scene: Scene,
  command: CommandByName[Name],
): void {
  steps[name](scene, command);
}
