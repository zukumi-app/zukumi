import { boardDetailsSchema, invitationSchema } from '@zukumi/model/service';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createClock } from '../src/clock.ts';
import { demoLanguages } from '../src/demo/demo-board.ts';
import { createDemoLinks, demoLinkToken } from '../src/demo/demo-links.ts';
import { demoId } from '../src/identity/demo-persons.ts';
import { Client } from './support/client.ts';
import { joinedGuest } from './support/guests.ts';
import { startServer, type TestServer } from './support/server.ts';

let server: TestServer;

beforeAll(async () => {
  server = await startServer();
  await createDemoLinks(server.database, createClock());
});

afterAll(async () => {
  await server.close();
});

it.each(demoLanguages)(
  'BRD-07 AK2: with the demo link for the language %s should let a guest edit the demo board',
  async (language) => {
    const guest = await joinedGuest(server.url, demoLinkToken(language));

    const details = await guest.get(
      `/api/boards/${demoId(`board/${language}`)}`,
      boardDetailsSchema,
    );

    expect(details).toMatchObject({ language, right: 'edit' });
  },
);

it('BRD-07 AK2: with another start should not bring a revoked link back', async () => {
  const mira = await server.signIn('mira');
  await mira.request('DELETE', `/api/boards/${demoId('board/en')}/links/${demoId('link/en')}`);

  await createDemoLinks(server.database, createClock());

  const { body } = await new Client(server.url).request('POST', '/api/invitations', {
    body: { token: demoLinkToken('en') },
  });
  expect(invitationSchema.parse(body).state).toBe('ended');
});

it('with a revoked link forgotten after its time should not make it valid again', async () => {
  await server.database.deleteFrom('share_link').where('id', '=', demoId('link/de')).execute();
  const later = new Date(Date.now() + 121 * 24 * 60 * 60 * 1000);

  await createDemoLinks(server.database, { ...createClock(), now: () => later });

  const links = server.database.selectFrom('share_link').select('id');
  expect(await links.where('id', '=', demoId('link/de')).execute()).toEqual([]);
});
