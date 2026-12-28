import { emptyTextField, limits, plainText } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  jonas,
  MemoryQueue,
  mira,
  newId,
  noteProps,
  openTab,
  pass,
  TestServer,
} from './test-support';
import { createNote, contentOf, write } from './test-support/session-steps';

let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

it('ZUS-05 AK2: with text for a note that someone has just deleted should keep it', async () => {
  const queue = new MemoryQueue();
  const first = await openTab(server, { queue });
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const note = createNote(first.session);
  await pass();
  second.session.perform({ operations: [{ op: 'delete', object: note }] });
  // The server has deleted it, the news is still on its way.
  await pass(20);
  expect(first.session.view.get(note)).toBeDefined();

  write(first.session, note, 'Lend a ladder');
  await pass();

  expect(first.session.state.keptTexts).toMatchObject([{ object: note, cause: 'deleted' }]);
  expect(queue.texts.size).toBe(1);
  const [kept] = first.session.state.keptTexts;
  first.session.forgetText(kept?.id ?? '');
  await pass(0);
  expect(queue.texts.size).toBe(0);
});

it('ZUS-05 AK2: with a kept text inserted should put it on the board as a new note', async () => {
  const { session, queue } = await openTab(server);
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const note = createNote(session);
  await pass();
  second.session.perform({ operations: [{ op: 'delete', object: note }] });
  await pass(20);
  write(session, note, 'Lend a ladder');
  await pass();

  await session.insertText(session.state.keptTexts[0]?.id ?? '', { x: 7, y: 8 });
  await pass();

  const [saved] = [...server.board.state.objects.values()];
  expect(saved?.props).toMatchObject({ x: 7, y: 8 });
  expect(plainText(saved?.texts['text']?.content ?? { type: 'doc', content: [] })).toBe(
    'Lend a ladder',
  );
  expect(session.state.keptTexts).toEqual([]);
  expect(queue.texts.size).toBe(0);
});

it('ZUS-05 AK2: with the right to edit gone should keep the text instead of inserting it nowhere', async () => {
  const { session, queue } = await openTab(server);
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const note = createNote(session);
  await pass();
  second.session.perform({ operations: [{ op: 'delete', object: note }] });
  await pass(20);
  write(session, note, 'Lend a ladder');
  await pass();
  const [kept] = session.state.keptTexts;
  server.board.changeRight(mira.account, 'view');
  await pass();

  await session.insertText(kept?.id ?? '', { x: 7, y: 8 });
  await pass();

  expect(kept).toBeDefined();
  expect(session.state.keptTexts).toEqual([kept]);
  expect(queue.texts.size).toBe(1);
});

it('ZUS-04 AK3, ZUS-05 AK2: with the right to edit gone while away should offer what was written meanwhile', async () => {
  const { session, queue } = await openTab(server);
  await pass();
  const note = createNote(session);
  await pass();
  server.disconnect();
  write(session, note, 'Lend a ladder');
  await pass(100);
  server.board.changeRight(mira.account, 'view');

  server.isReachable = true;
  await pass(12_000);

  const { keptTexts, status, waitingObjects } = session.state;
  expect(keptTexts).toMatchObject([
    { object: note, field: 'text', content: contentOf('Lend a ladder'), cause: 'forbidden' },
  ]);
  expect({ status, waitingObjects }).toEqual({ status: 'saved', waitingObjects: 0 });
  expect([queue.queued.size, queue.texts.size]).toEqual([0, 1]);
});

it('ZUS-05 AK2: with several kept texts of one note should still offer all of them after a reload', async () => {
  const queue = new MemoryQueue();
  const first = await openTab(server, { queue });
  await pass();
  const object = newId();
  const kept = (text: string) => ({
    object,
    field: 'text',
    content: {
      type: 'doc' as const,
      content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text }] }],
    },
  });
  first.session.keepText(kept('First'), 'limit_reached');
  first.session.keepText(kept('Second'), 'limit_reached');
  first.session.keepText(kept('Second and more'), 'limit_reached');
  await pass();
  first.session.stop();

  const { session } = await openTab(server, { queue });
  await pass();

  expect(session.state.keptTexts.map(({ content }) => plainText(content))).toEqual([
    'First',
    'Second and more',
  ]);
});

it('ZUS-05 AK2: with a text refused should forget the change and keep the text in one step', async () => {
  const queue = new MemoryQueue();
  const save = vi.spyOn(queue, 'save');
  const { session } = await openTab(server, { queue });
  await pass();
  const object = newId();
  session.perform({ operations: [{ op: 'create', object, kind: 'note', props: noteProps() }] });
  await pass();
  const content = {
    type: 'doc' as const,
    content: [
      {
        type: 'paragraph' as const,
        content: [{ type: 'text' as const, text: 'x'.repeat(limits.textCharacters + 1) }],
      },
    ],
  };
  const update = textUpdateFrom(content, emptyTextField(object));

  session.perform({
    operations: [{ op: 'text', object, field: 'text', generation: object, update }],
    texts: [{ object, field: 'text', content }],
  });
  await pass();

  const kept = save.mock.calls.map(([change]) => change).filter(({ keep = [] }) => keep.length > 0);
  expect(kept).toHaveLength(1);
  expect(kept[0]?.remove).toHaveLength(1);
});

it('ZUG-10 AK4: with the right to edit gone should not save a text undo has brought back', async () => {
  const { session, queue } = await openTab(server);
  await pass();
  const object = createNote(session);
  await pass();
  server.board.changeRight(mira.account, 'view');
  await pass();
  const content = contentOf('Lend a ladder');
  const update = textUpdateFrom(content, emptyTextField(object));

  session.applyText(
    [{ op: 'text', object, field: 'text', generation: object, update }],
    [{ object, field: 'text', content }],
  );

  expect(queue.queued.size).toBe(0);
  expect(plainText(session.view.get(object)?.texts['text']?.content ?? contentOf('?'))).toBe('');
});
