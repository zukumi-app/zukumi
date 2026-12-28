import {
  emptyTextField,
  kinds,
  plainText,
  type Id,
  type Operation,
  type Point,
  type RichText,
  type WritableProps,
} from '@zukumi/model';
import type { RoundInfo } from '@zukumi/model/service';
import { exampleObject } from '@zukumi/model/testing';
import { textUpdateFrom } from '@zukumi/model/text';
import { vi } from 'vitest';
import type { BoardSession } from '../../connection/board-session';
import {
  jonas,
  mira,
  newId,
  noteProps,
  openTab,
  pass,
  TestServer,
  type TestTab,
} from '../../connection/test-support';
import { lockedByRound, openRound, RoundServer } from '../test-support';

export let server: TestServer;

export let rounds: RoundServer;

export function startServers(): () => void {
  vi.useFakeTimers();
  server = new TestServer();
  rounds = new RoundServer();
  return () => {
    vi.useRealTimers();
  };
}

type TabChoice = Pick<TestTab, 'queue' | 'hiddenNotes'>;

export async function openMira(kept: Partial<TabChoice> = {}): Promise<TestTab> {
  const openSocket = rounds.behind(server.socketFor(mira, 0));
  const tab = await openTab(server, { ...kept, ports: { openSocket } });
  await pass();
  await vi.dynamicImportSettled();
  return tab;
}

export async function openJonas(): Promise<TestTab> {
  const openSocket = rounds.behind(server.socketFor(jonas, 1));
  const tab = await openTab(server, { person: jonas, ports: { openSocket } });
  await pass();
  return tab;
}

export function begin(change: Partial<RoundInfo> = {}): void {
  server.rules = [lockedByRound];
  rounds.change(openRound(change));
}

/** The server shows the saved notes to everybody after a second, all under new texts. */
export function reveal(): void {
  server.rules = [];
  const shownAt = new Date(Date.now() + 1_000).toISOString();
  const operations = [...rounds.saved.values()].map(({ id, place, look, content }) => ({
    op: 'put' as const,
    object: {
      id,
      kind: 'note' as const,
      props: {
        ...exampleObject('note', id).props,
        ...place,
        ...look,
      },
      texts: { text: fieldWith(content, id) },
    },
  }));
  server.board.change(0, operations, shownAt);
  rounds.change(rounds.round === null ? null : { ...rounds.round, shownAt });
}

export function richText(text: string): RichText {
  return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
}

function fieldWith(content: RichText | null, note: Id) {
  const empty = emptyTextField(note);
  return content === null ? empty : { ...empty, content, tail: [textUpdateFrom(content, empty)] };
}

export function createNote(session: BoardSession, x = 0): Id {
  const object = newId();
  session.perform({
    operations: [{ op: 'create', object, kind: 'note', props: noteProps({ x }) }],
  });
  return object;
}

export function shapeProps(change: Partial<WritableProps<'shape'>> = {}): WritableProps<'shape'> {
  return { ...kinds.shape.defaults(), x: 0, y: 0, order: 'V00000', ...change };
}

export function stackProps(): WritableProps<'stack'> {
  return { ...kinds.stack.defaults(), x: 400, y: 300, order: 'V00001' };
}

export function stackWith(notes: readonly Id[], place: Point): Operation[] {
  const stack = newId();
  return [
    { op: 'create', object: stack, kind: 'stack', props: { ...stackProps(), ...place } },
    ...notes.map((object) => ({
      ...{ op: 'create' as const, object, kind: 'note' as const },
      props: noteProps({ parent: stack }),
    })),
  ];
}

export function write(session: BoardSession, object: Id, text: string): void {
  const content = richText(text);
  const field = session.view.get(object)?.texts['text'] ?? emptyTextField(object);
  const operation: Operation = {
    op: 'text',
    object,
    field: 'text',
    generation: field.generation,
    update: textUpdateFrom(content, field),
  };
  session.perform({ operations: [operation], texts: [{ object, field: 'text', content }] });
}

export function textOf(session: BoardSession, object: Id): string | null {
  const content = session.view.get(object)?.texts['text']?.content;
  return content === undefined ? null : plainText(content);
}

/** Where the notes of a stack lie that is copied there. */
export const edges = [
  ['left', { x: -10_000_000, y: 300 }, { x: -9_999_980, y: 320 }],
  ['top', { x: 400, y: -10_000_000 }, { x: 420, y: -9_999_980 }],
  ['right', { x: 9_999_990, y: 300 }, { x: 10_000_000, y: 320 }],
  ['bottom', { x: 400, y: 9_999_990 }, { x: 420, y: 10_000_000 }],
] as const;

/** Writes offline, while the round ends for the others. */
export async function comeLate({ session }: TestTab, change: () => void): Promise<void> {
  await pass();
  server.disconnect();
  change();
  reveal();
  await pass(2_000);
  server.isReachable = true;
  session.reconnect();
  await pass();
}

/** The browser takes everything but texts to keep. */
export function refuseTexts({ queue }: TestTab): void {
  const save = queue.save.bind(queue);
  vi.spyOn(queue, 'save').mockImplementation((change) =>
    change.keep === undefined ? save(change) : Promise.reject(new Error('The disk is full')),
  );
}

/** The selection the others have received last from Mira. */
export function shownSelection(tab: TestTab): readonly Id[] {
  return tab.session.state.people.find(({ name }) => name === 'Mira')?.presence.selection ?? [];
}
