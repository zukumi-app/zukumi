import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { z } from 'zod';
import { accountOf } from '../test/support/server.ts';
import { boardName, Scene } from './support/scene.ts';
import { tracesOf } from './support/traces.ts';

/** Keeps every field, because dropping one could drop the leak. */
const pageSchema = z.looseObject({ items: z.array(z.looseObject({ kind: z.string() })) });

/** Sees that something is wrong and says so. */
const reporter = 'emil';
let scene: Scene;

beforeEach(async () => {
  // The owner has the board closed, so a notification has to do.
  scene = await Scene.create([reporter, 'lotte', 'guest']);
});

afterEach(async () => {
  await scene.close();
});

/** Makes a report and skips the time until it shows up. */
async function report(): Promise<void> {
  const observer = scene.observers.find(({ name }) => name === reporter);
  const answer = await observer?.client.request('POST', `/api/boards/${scene.board}/reports`, {
    body: { object: scene.openNote },
  });
  if (answer?.status !== 204) throw new Error('The report was refused');
  await sql`update report set shown_at = now()`.execute(scene.database);
  await expect
    .poll(
      async () => {
        const { rows } = await sql`select from report where not is_told`.execute(scene.database);
        return rows.length;
      },
      { timeout: 10_000 },
    )
    .toBe(0);
}

it('ZUS-11 AK4: with a report should notify the owner without naming anybody or anything', async () => {
  await report();

  const { status, body } = await scene.owner.request('GET', '/api/me/notifications');

  const page = pageSchema.parse(body);
  const notices = page.items.filter(({ kind }) => kind === 'reported');
  const text = JSON.stringify({ ...page, items: notices });
  const heard = [{ at: 0, channel: 'notification', text }];
  expect(status).toBe(200);
  expect(notices).toEqual([
    {
      id: expect.any(String) as unknown,
      kind: 'reported',
      at: expect.any(String) as unknown,
      isRead: false,
      board: { id: scene.board, name: boardName },
      target: {},
      by: null,
    },
  ]);
  expect(
    [accountOf(reporter), scene.openNote, 'Bring your own chair'].flatMap((each) =>
      tracesOf(each, heard),
    ),
  ).toEqual([]);
});

it('ZUS-11 AK4: with a report should tell people who may not moderate nothing about it', async () => {
  await report();

  for (const observer of scene.observers) {
    await observer.ask('GET /api/me/notifications', '/api/me/notifications');
    await observer.ask('GET /api/boards/:board/reports', `/api/boards/${scene.board}/reports`);
    await observer.connect(await scene.stand());
  }

  const heard = scene.observers.flatMap((observer) => observer.heard);
  expect(heard.length).toBeGreaterThan(0);
  expect(heard.filter(({ text }) => /"reported"|"area":"reports"/.test(text))).toEqual([]);
});

it('ZUS-11 AK4: with a report should not name the person in the log or on the bus', async () => {
  await report();

  const between = scene.heard.filter(
    ({ channel, text }) => channel === 'log' || text.includes('"type":"reports"'),
  );
  expect(between.length).toBeGreaterThan(0);
  expect(between.filter(({ text }) => text.includes(accountOf(reporter)))).toEqual([]);
});
