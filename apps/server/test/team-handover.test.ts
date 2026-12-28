import { belongingsSchema, teamMembersSchema, teamsSchema } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { offerDeletion, orderDeletion } from './support/account-deletion.ts';
import { accountOf } from './support/server.ts';
import { mira, aylin, emil, ask, createTeam, putMember, prepare, reset } from './support/teams.ts';

beforeEach(prepare);

afterEach(reset);

it('VWC-03 AK2: with the only owner of a team should list it, but hand it over only once they are blocked', async () => {
  const [alone, shared] = [await createTeam(aylin, 'Alone'), await createTeam(aylin, 'Shared')];
  await putMember(aylin, alone, 'emil');
  await putMember(aylin, shared, 'emil', 'owner');
  const account = `/api/organization/accounts/${accountOf('aylin')}`;
  const { teams } = await mira.get(`${account}/belongings`, belongingsSchema);

  const { status } = await mira.request('POST', `${account}/handover`, {
    body: { team: alone, to: accountOf('emil') },
  });

  const { members } = await aylin.get(`/api/teams/${alone}/members`, teamMembersSchema);
  expect(teams).toMatchObject([
    { team: { id: alone, name: 'Alone' }, people: [{ id: accountOf('emil') }] },
  ]);
  expect(status).toBe(400);
  expect(members.find(({ person }) => person.id === accountOf('emil'))?.role).toBe('member');
});

it('VWC-03 AK2: with the only owner of a team blocked should hand the team over before deleting', async () => {
  offerDeletion(true);
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const account = `/api/organization/accounts/${accountOf('aylin')}`;
  await ask(mira, 'PUT', `${account}/block`);
  const refused = await orderDeletion(mira, accountOf('aylin'));

  await ask(mira, 'POST', `${account}/handover`, { team, to: accountOf('emil') });

  const allowed = await orderDeletion(mira, accountOf('aylin'));
  const { teams } = await emil.get('/api/teams', teamsSchema);
  expect(refused).toMatchObject({ status: 409, body: { code: 'last_owner' } });
  expect(allowed.status).toBe(200);
  expect(teams).toMatchObject([{ id: team, role: 'owner' }]);
});
