import { sql } from 'kysely';
import { expect, it } from 'vitest';
import {
  aylin,
  changeSettings,
  eventsOf,
  jonas,
  meOf,
  mira,
  prepareTests,
  server,
} from './administration-setup.ts';
import { createLink, joinedGuest } from './support/guests.ts';

prepareTests();

it('with somebody who does not administer should not let them switch a plugin', async () => {
  const guest = await server.signIn('lotte');
  const patch = { plugins: { markdown: true } };

  const answers = await Promise.all([aylin, guest].map((client) => changeSettings(client, patch)));

  expect(answers.map(({ status }) => status)).toEqual([403, 403]);
  expect((await changeSettings(jonas, patch)).status).toBe(200);
});

it('with a plugin switched on and off should tell everybody, guests too, and record both', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'view');
  const guest = await joinedGuest(server.url, token);
  const [before] = await meOf(aylin);

  await changeSettings(mira, { plugins: { markdown: true } });

  const during = await meOf(aylin, guest);
  await changeSettings(mira, { plugins: { markdown: false } }, 1);
  const after = await meOf(aylin, guest);
  expect(before?.plugins).toEqual([]);
  expect(during.map(({ plugins }) => plugins)).toEqual([['markdown'], ['markdown']]);
  expect(after.map(({ plugins }) => plugins)).toEqual([[], []]);
  const events = await eventsOf('organization.changed');
  expect(events.map(({ laterSetting }) => laterSetting)).toEqual(
    expect.arrayContaining([
      { setting: 'plugins.markdown', before: false, after: true },
      { setting: 'plugins.markdown', before: true, after: false },
    ]),
  );
});

it('with another plugin switched on should leave the first one as it is', async () => {
  await changeSettings(mira, { plugins: { markdown: true } });

  await changeSettings(mira, { plugins: { code: true } }, 1);

  const [seen] = await meOf(aylin);
  expect(seen?.plugins).toEqual(['markdown', 'code']);
});

it('with a plugin nobody knows should refuse it', async () => {
  const { status } = await changeSettings(mira, { plugins: { unknown: true } });

  expect(status).toBe(400);
});

it('with a plugin that this version no longer brings along should say nothing of it and keep it', async () => {
  const stored = () =>
    server.database.selectFrom('organization').select('plugins').executeTakeFirstOrThrow();
  await sql`update organization set plugins = '{former-one}'`.execute(server.database);

  const [seen] = await meOf(aylin);
  await changeSettings(mira, { plugins: { markdown: true } });

  expect(seen?.plugins).toEqual([]);
  expect((await stored()).plugins).toEqual(['former-one', 'markdown']);
});
