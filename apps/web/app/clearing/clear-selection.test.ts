import { emptyTextField, kinds, limits, plainText, type Id, type Operation } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it, vi } from 'vitest';
import type { BoardSession } from '../connection/board-session';
import { newId, noteProps, openTab, pass, TestServer } from '../connection/test-support';
import * as versions from '../versions/routes';
import { ClearSelection } from './clear-selection';
import * as routes from './routes';

vi.mock('./routes');
vi.mock('../versions/routes');
const server = vi.mocked(routes);
const saveVersion = vi.mocked(versions.saveVersion);
const failed = vi.fn<() => void>();
const label = newId();

let session: BoardSession;

beforeEach(async () => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  server.clearReactions.mockResolvedValue('cleared');
  server.restoreReactions.mockResolvedValue();
  ({ session } = await openTab(new TestServer()));
  await pass();
  return () => {
    session.stop();
    vi.useRealTimers();
  };
});

/** Replaces the text of a note. */
function rewrite(object: Id, text: string): void {
  const field = session.view.get(object)?.texts['text'] ?? emptyTextField(object);
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text }] }],
  };
  const update = textUpdateFrom(content, field);
  session.perform({
    operations: [{ op: 'text', object, field: 'text', generation: field.generation, update }],
    texts: [{ object, field: 'text', content }],
  });
}

/** Creates an object with a text. */
function create(object: Id, text: string, ...operations: Operation[]): void {
  const field = emptyTextField(object);
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text }] }],
  };
  const update = textUpdateFrom(content, field);
  session.perform({
    operations: [
      ...operations,
      { op: 'text', object, field: 'text', generation: field.generation, update },
    ],
    texts: [{ object, field: 'text', content }],
  });
}

/** A note with a label. */
function write(text: string, props = {}): Id {
  const object = newId();
  const labels = { [`labels/${label}`]: 'Food' };
  create(object, text, {
    op: 'create',
    object,
    kind: 'note',
    props: { ...noteProps(props), ...labels },
  });
  return object;
}

const clearing = (chosen: readonly Id[], reacted: readonly Id[] = []): ClearSelection =>
  new ClearSelection(chosen, {
    board: 'board',
    session: () => session,
    hasReactions: (id) => reacted.includes(id),
    failed,
  });

const contentsOf = (id: Id) => {
  const note = session.view.get(id);
  const labels = Object.entries(note?.props ?? {}).filter(
    ([name, value]) => name.startsWith('labels/') && value !== null,
  );
  return [plainText(note?.texts['text']?.content ?? emptyTextField(id).content), labels.length];
};

it('WRK-14 AK2, AK3: with some notes should count those that lose something and those that stay', async () => {
  const chosen = [write('Bread'), write('Milk'), write('Rules', { locked: true })];

  const counts = await clearing(chosen).count();

  expect(counts).toEqual({ cleared: 2, kept: 1 });
  expect(saveVersion).not.toHaveBeenCalled();
});

it('WRK-14 AK1: with notes chosen should empty them and leave the others', async () => {
  const [chosen, other] = [write('Bread', { color: 'mint' }), write('Milk')];

  await clearing([chosen]).run();

  expect(contentsOf(chosen)).toEqual(['', 0]);
  expect(session.view.get(chosen)?.props).toMatchObject({ color: 'mint' });
  expect(contentsOf(other)).toEqual(['Milk', 1]);
});

it('WRK-14 AK1: with a frame chosen should empty what it holds and keep its title', async () => {
  const frame = newId();
  const { x, y, order } = noteProps();
  const props = { ...kinds.frame.defaults(), x, y, order };
  create(frame, 'Ideas', { op: 'create', object: frame, kind: 'frame', props });
  const inside = write('Bread', { parent: frame });

  await clearing([frame]).run();

  expect(contentsOf(inside)).toEqual(['', 0]);
  expect(contentsOf(frame)).toEqual(['Ideas', 0]);
});

it('WRK-14 AK1: with a free text chosen as well should leave it and still clear the rest', async () => {
  const [object, note] = [newId(), write('Milk')];
  const { x, y, order } = noteProps();
  const props = { ...kinds.text.defaults(), x, y, order };
  create(object, 'Bread', { op: 'create', object, kind: 'text', props });

  const counts = await clearing([object, note]).run();

  expect(counts).toEqual({ cleared: 1, kept: 0 });
  expect([contentsOf(object), contentsOf(note)]).toEqual([
    ['Bread', 0],
    ['', 0],
  ]);
});

it('SVE-03 AK1: with contents about to be cleared should secure the board as it was', async () => {
  const note = write('Bread');
  const secured: unknown[] = [];
  saveVersion.mockImplementation((board, name) => {
    secured.push([board, name, contentsOf(note), server.clearReactions.mock.calls.length]);
    return Promise.resolve({ id: 'before', at: '', kind: 'automatic', name: null, by: null });
  });

  await clearing([note], [note]).run();

  expect(secured).toEqual([['board', null, ['Bread', 1], 0]]);
  expect(contentsOf(note)).toEqual(['', 0]);
});

it('WRK-14 AK2: with others writing after the confirmation should leave what they wrote', async () => {
  const frame = newId();
  const { x, y, order } = noteProps();
  const props = { ...kinds.frame.defaults(), x, y, order };
  create(frame, 'Ideas', { op: 'create', object: frame, kind: 'frame', props });
  const old = write('Bread', { parent: frame });
  const continued = write('Milk', { parent: frame });
  const late: Id[] = [];
  server.clearReactions.mockImplementation(() => {
    rewrite(continued, 'Milk and honey');
    late.push(write('Butter', { parent: frame }));
    return Promise.resolve('cleared');
  });

  const counts = await clearing([frame]).run();

  expect([old, continued, ...late].map(contentsOf)).toEqual([
    ['', 0],
    ['Milk and honey', 0],
    ['Butter', 1],
  ]);
  expect(counts).toEqual({ cleared: 2, kept: 0 });
});

it('WRK-14 AK2: with the board not secured should clear nothing', async () => {
  const note = write('Bread');
  saveVersion.mockRejectedValue(new Error('round_running'));

  const run = clearing([note], [note]).run();

  await expect(run).rejects.toThrow('round_running');
  expect(contentsOf(note)).toEqual(['Bread', 1]);
  expect(server.clearReactions).not.toHaveBeenCalled();
});

it('WRK-14 AK2: with a round that has just begun should clear nothing', async () => {
  const note = write('Bread');
  server.clearReactions.mockRejectedValue(new Error('round_running'));

  const run = clearing([note]).run();

  await expect(run).rejects.toThrow('round_running');
  expect(contentsOf(note)).toEqual(['Bread', 1]);
});

it('WRK-14 AK2: with one step back should bring texts, labels and reactions back', async () => {
  const notes = [write('Bread'), write('Milk')];
  await clearing(notes, notes).run();

  session.undo();
  await pass();

  expect(notes.map(contentsOf)).toEqual([
    ['Bread', 1],
    ['Milk', 1],
  ]);
  expect(server.restoreReactions).toHaveBeenCalledExactlyOnceWith('board', 'cleared');
});

it('WRK-14 AK2: with the step repeated should clear the reactions again after they came back', async () => {
  const note = write('Bread');
  await clearing([note], [note]).run();
  const order: string[] = [];
  server.restoreReactions.mockImplementation(async () => {
    await pass(10);
    order.push('restored');
  });
  server.clearReactions.mockImplementation(() => {
    order.push('cleared');
    return Promise.resolve('again');
  });
  session.undo();

  session.redo();
  await pass(100);

  expect(order).toEqual(['restored', 'cleared']);
  expect(server.clearReactions).toHaveBeenLastCalledWith('board', [note], 'cleared');
  expect(contentsOf(note)).toEqual(['', 0]);
});

it('WRK-14 AK1: with nothing but reactions should clear them as one step', async () => {
  const note = newId();
  session.perform({
    operations: [{ op: 'create', object: note, kind: 'note', props: noteProps() }],
  });

  const counts = await clearing([note], [note]).run();
  session.undo();
  await pass();

  expect(counts).toEqual({ cleared: 1, kept: 0 });
  expect(server.restoreReactions).toHaveBeenCalledOnce();
  expect(session.view.get(note)).toBeDefined();
});

it('WRK-14 AK2: with reactions that cannot come back should say so', async () => {
  const note = write('Bread');
  await clearing([note], [note]).run();
  const error = new Error('offline');
  server.restoreReactions.mockRejectedValue(error);

  session.undo();
  await pass();

  expect(failed).toHaveBeenCalledWith(error);
  expect(contentsOf(note)).toEqual(['Bread', 1]);
});

it('with more reactions than one request holds should bring the first ones back after an error', async () => {
  const notes = Array.from({ length: limits.clearedNotes + 1 }, () => newId());
  session.perform({
    operations: notes.map((object) => ({ op: 'create', object, kind: 'note', props: noteProps() })),
  });
  server.clearReactions.mockResolvedValueOnce('first').mockRejectedValue(new Error('offline'));

  await expect(clearing(notes, notes).run()).rejects.toThrow('offline');
  await pass();

  expect(server.restoreReactions).toHaveBeenCalledExactlyOnceWith('board', 'first');
});
