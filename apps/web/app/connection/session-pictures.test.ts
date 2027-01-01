import { emptyTextField, kinds, limits, plainText, type Id } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it, vi } from 'vitest';
import type { BoardSession } from './board-session';
import { jonas, MemoryQueue, newId, noteProps, openTab, pass, TestServer } from './test-support';
import { contentOf } from './test-support/session-steps';

let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

it('OBJ-07: with a picture the server does not have should name it instead of an error', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const [object, media] = [newId(), newId()];
  const box = { x: 3, y: 5, width: 40, height: 20 };
  const props = { ...kinds.image.defaults(), ...box, order: 'V00000', media };

  session.perform({ operations: [{ op: 'create', object, kind: 'image', props }] });
  const isWaiting = session.isWaitingFor(media);
  await pass();

  expect(isWaiting).toBe(true);
  expect(events.pictureMissing).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ media, object, box }),
  );
  expect(events.rejected).not.toHaveBeenCalled();
  expect(session.isWaitingFor(media)).toBe(false);
  expect(session.view.get(object)).toBeUndefined();
});

/** Adds pictures the server does not have, all in one step. */
function addImages(session: BoardSession, media: Id, ...places: number[]): Id[] {
  const size = { y: 5, width: 40, height: 20 };
  const operations = places.map((x) => {
    const props = { ...kinds.image.defaults(), ...size, x, order: 'V00000', media };
    return { op: 'create' as const, object: newId(), kind: 'image' as const, props };
  });
  session.perform({ operations });
  return operations.map(({ object }) => object);
}

it('OBJ-07: with a missing picture deleted again before the answer should not name it', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const media = newId();
  const [object] = addImages(session, media, 1);
  const [copy = ''] = addImages(session, media, 100);
  session.perform({ operations: [{ op: 'delete', object: copy }] });

  await pass();

  expect(events.pictureMissing).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ media, object }),
  );
});

it('OBJ-07: with several missing pictures added in one step should name all of them', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const media = newId();
  const objects = addImages(session, media, 1, 100, 200);

  await pass();

  const named = events.pictureMissing.mock.calls.map(([picture]) => picture);
  expect(named.map(({ object }) => object)).toEqual(objects);
  expect(events.rejected).not.toHaveBeenCalled();
});

it('OBJ-07: with a missing picture moved before the answer should name its last place', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const media = newId();
  const [object = ''] = addImages(session, media, 1);
  session.perform({ operations: [{ op: 'set', object, props: { x: 500 } }] });

  await pass();

  const box = { x: 500, y: 5, width: 40, height: 20 };
  expect(events.pictureMissing).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ media, object, box }),
  );
});

it('WRK-04 AK15: with a missing picture from a round without names should tell which round it was', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const [media, round] = [newId(), newId()];
  session.setIncognito({ unnamedBy: round });
  addImages(session, media, 1);
  session.setIncognito(null);

  await pass();

  expect(events.pictureMissing).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ media, unnamedBy: round }),
  );
});

it('OBJ-07: with a missing picture cropped and described before the answer should name what was done to it', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const [object = ''] = addImages(session, newId(), 1);
  const props = { crop: { x: 0, y: 0, width: 0.5, height: 1 }, alternative: 'A wall' };
  session.perform({ operations: [{ op: 'set', object, props }] });

  await pass();

  expect(events.pictureMissing.mock.lastCall?.[0].props).toMatchObject(props);
});

it('OBJ-07, ZFL-16 AK2: with a note added in one step with a missing picture should keep the note and its text', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const [object, note, media] = [newId(), newId(), newId()];
  const box = { x: 3, y: 5, width: 40, height: 20 };
  const props = { ...kinds.image.defaults(), ...box, order: 'V00000', media };
  const content = contentOf('Ladder');
  const update = textUpdateFrom(content, emptyTextField(note));

  session.perform({
    operations: [
      { op: 'create', object, kind: 'image', props },
      { op: 'create', object: note, kind: 'note', props: noteProps() },
      { op: 'text', object: note, field: 'text', generation: note, update },
    ],
    texts: [{ object: note, field: 'text', content }],
  });
  await pass();
  await pass();

  const other = await openTab(server, { person: jonas, instance: 1 });
  const arrived = other.session.view.get(note)?.texts['text'] ?? emptyTextField(note);
  expect(plainText(arrived.content)).toBe('Ladder');
  expect(events.pictureMissing).toHaveBeenCalledOnce();
  expect(session.state.keptTexts).toEqual([]);
});

it('OBJ-07: with two different missing pictures added in one step should name both', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const pictures = [newId(), newId()];
  const box = { x: 3, y: 5, width: 40, height: 20 };

  session.perform({
    operations: pictures.map((media) => ({
      op: 'create',
      object: newId(),
      kind: 'image',
      props: { ...kinds.image.defaults(), ...box, order: 'V00000', media },
    })),
  });
  await pass();
  await pass();

  const named = events.pictureMissing.mock.calls.map(([{ media }]) => media);
  expect(named.toSorted()).toEqual(pictures.toSorted());
});

it('ZUS-04 AK3: with an old change discarded should name the pictures nothing waits for any more', async () => {
  const queue = new MemoryQueue();
  const first = await openTab(server, { queue });
  await pass();
  server.disconnect();
  const [once, twice] = [newId(), newId()];
  addImages(first.session, once, 1);
  addImages(first.session, twice, 100);
  addImages(first.session, twice, 200);
  await pass(100);
  first.session.stop();
  await pass(limits.entryRetentionMs);
  server.isReachable = true;
  const { session } = await openTab(server, { queue });
  await pass();
  const [ofOnce, ofTwice] = session.state.undecided.map(({ transaction }) => transaction.id);

  const discarded = [session.discard(ofOnce ?? ''), session.discard(ofTwice ?? '')];

  expect(discarded).toEqual([[once], []]);
});
