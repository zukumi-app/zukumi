import { kinds, type Id } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import type { BoardSession } from './board-session';
import { newId, openTab, pass, TestServer } from './test-support';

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
  expect(events.pictureMissing).toHaveBeenCalledExactlyOnceWith({ media, object, box });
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
  expect(events.pictureMissing).toHaveBeenCalledExactlyOnceWith({ media, object, box });
});
