import { accessRequestsSchema } from '@zukumi/model/service';
import {
  accountPath,
  aylin,
  boardWithNote,
  deletionOfTemplate,
  linkToken,
  look,
  made,
  mira,
  newKey,
  newProject,
  newTeam,
  saveTemplate,
  server,
  type Ask,
} from './audit-elsewhere-setup.ts';
import { offerDeletion, orderDeletion } from './support/account-deletion.ts';
import { Client, idIn } from './support/client.ts';
import { createLink, join } from './support/guests.ts';
import { putLogo } from './support/logos.ts';
import { accountOf } from './support/server.ts';

/** Each prepares everything and returns the request itself. */
export const requests: Readonly<Record<string, () => Promise<Ask> | Ask>> = {
  'POST /auth/demo': () => () =>
    new Client(server.url).request('POST', '/auth/demo', { body: { person: 'mira' } }),
  'POST /auth/logout': () => () => aylin.request('POST', '/auth/logout'),
  'POST /auth/logout-all': () => () => aylin.request('POST', '/auth/logout-all'),

  'POST /api/invitations': async () => {
    const token = await linkToken();
    return () => mira.request('POST', '/api/invitations', { body: { token } });
  },
  'POST /api/invitations/accept': async () => {
    const token = await linkToken();
    return () => mira.request('POST', '/api/invitations/accept', { body: { token } });
  },
  'POST /api/guest': async () => {
    const token = await linkToken();
    return () => join(new Client(server.url), token);
  },
  'PATCH /api/me/preferences': () => () =>
    aylin.request('PATCH', '/api/me/preferences', { body: { colorScheme: 'dark' } }),
  'PUT /api/me/notifications/read': () => () =>
    aylin.request('PUT', '/api/me/notifications/read', {
      body: { until: new Date().toISOString() },
    }),
  'POST /api/problems': () => () =>
    aylin.request('POST', '/api/problems', {
      body: { requestId: null, browser: 'Firefox 151', version: '1.0.0' },
    }),
  'POST /api/boards': () => () =>
    aylin.request('POST', '/api/boards', {
      headers: newKey(),
      body: { name: 'Plans', language: 'en' },
    }),
  'POST /api/boards/:board/reason': async () => {
    const team = await newTeam();
    const place = { type: 'team', team, project: null };
    const { body } = await aylin.request('POST', '/api/boards', {
      headers: newKey(),
      body: { name: 'Plans', language: 'en', place },
    });
    const id = idIn({ body });
    return () => mira.request('POST', `/api/boards/${id}/reason`, { body: { reason: 'security' } });
  },

  'PATCH /api/organization': () => () =>
    mira.request('PATCH', '/api/organization', {
      headers: { 'if-match': '"0"' },
      body: { name: 'Club house' },
    }),
  'POST /api/boards/place/preview': async () => {
    const body = { boards: [await aylin.createBoard()], place: { type: 'personal' } };
    return () => aylin.request('POST', '/api/boards/place/preview', { body });
  },
  'POST /api/organization/domains-check': () => () =>
    mira.request('POST', '/api/organization/domains-check', {
      body: { allowedDomains: ['example.org'] },
    }),
  'PATCH /api/organization/accounts/:account': () => () =>
    mira.request('PATCH', accountPath('aylin'), { body: { role: 'admin' } }),
  'PUT /api/organization/accounts/:account/block': () => () =>
    mira.request('PUT', accountPath('aylin', '/block')),
  'DELETE /api/organization/accounts/:account/block': async () => {
    await made(mira, 'PUT', accountPath('aylin', '/block'));
    return () => mira.request('DELETE', accountPath('aylin', '/block'));
  },
  'POST /api/organization/accounts/:account/deletion': () => {
    offerDeletion(true);
    return () => orderDeletion(mira, accountOf('aylin'));
  },
  'DELETE /api/organization/accounts/:account/deletion': async () => {
    offerDeletion(true);
    await orderDeletion(mira, accountOf('aylin'));
    return () => mira.request('DELETE', accountPath('aylin', '/deletion'));
  },
  'DELETE /api/organization/accounts/:account/links': async () => {
    const board = await mira.createBoard();
    await mira.share(board, accountOf('aylin'), 'full');
    await createLink(aylin, board);
    await made(mira, 'PUT', accountPath('aylin', '/block'));
    return () => mira.request('DELETE', accountPath('aylin', '/links'));
  },
  'POST /api/organization/accounts/:account/handover': async () => {
    const board = await aylin.createBoard();
    await aylin.share(board, accountOf('emil'), 'view');
    await made(mira, 'PUT', accountPath('aylin', '/block'));
    const body = { board, to: accountOf('emil') };
    return () => mira.request('POST', accountPath('aylin', '/handover'), { body });
  },

  'POST /api/teams': () => () => aylin.request('POST', '/api/teams', { body: look }),
  'PATCH /api/teams/:team': async () => {
    const team = await newTeam();
    return () => aylin.request('PATCH', `/api/teams/${team}`, { body: { name: 'Choir' } });
  },
  'PUT /api/teams/:team/logo': async () => {
    const team = await newTeam();
    return () => putLogo(aylin, team);
  },
  'DELETE /api/teams/:team/logo': async () => {
    const team = await newTeam();
    await putLogo(aylin, team);
    return () => aylin.request('DELETE', `/api/teams/${team}/logo`);
  },
  'DELETE /api/teams/:team': async () => {
    const team = await newTeam();
    return () => aylin.request('DELETE', `/api/teams/${team}`);
  },
  'PUT /api/teams/:team/members/:account': async () => {
    const path = `/api/teams/${await newTeam()}/members/${accountOf('emil')}`;
    return () => aylin.request('PUT', path, { body: { role: 'member' } });
  },
  'DELETE /api/teams/:team/members/:account': async () => {
    const path = `/api/teams/${await newTeam()}/members/${accountOf('emil')}`;
    await made(aylin, 'PUT', path, { role: 'member' });
    return () => aylin.request('DELETE', path);
  },
  'DELETE /api/teams/:team/members/:account (with rights of their own)': async () => {
    const team = await newTeam();
    const project = await newProject(team);
    const path = `/api/teams/${team}/members/${accountOf('emil')}`;
    await made(aylin, 'PUT', path, { role: 'member' });
    await made(aylin, 'PUT', `/api/projects/${project}/access/${accountOf('emil')}`, {
      right: 'full',
    });
    return () => aylin.request('DELETE', path);
  },
  'POST /api/teams/:team/projects': async () => {
    const path = `/api/teams/${await newTeam()}/projects`;
    return () => aylin.request('POST', path, { body: { name: 'Spring' } });
  },
  'PATCH /api/projects/:project': async () => {
    const path = `/api/projects/${await newProject(await newTeam())}`;
    return () => aylin.request('PATCH', path, { body: { name: 'Summer' } });
  },
  'DELETE /api/projects/:project': async () => {
    const path = `/api/projects/${await newProject(await newTeam())}`;
    return () => aylin.request('DELETE', path);
  },
  'PUT /api/projects/:project/access/:account': async () => {
    const project = await newProject(await newTeam());
    const path = `/api/projects/${project}/access/${accountOf('emil')}`;
    return () => aylin.request('PUT', path, { body: { right: 'view' } });
  },
  'DELETE /api/projects/:project/access/:account': async () => {
    const project = await newProject(await newTeam());
    const path = `/api/projects/${project}/access/${accountOf('emil')}`;
    await made(aylin, 'PUT', path, { right: 'view' });
    return () => aylin.request('DELETE', path);
  },

  'POST /api/access-requests': async () => {
    const body = { board: await aylin.createBoard() };
    return () => mira.request('POST', '/api/access-requests', { body });
  },
  'POST /api/access-requests/:request/answer': async () => {
    const board = await aylin.createBoard();
    await made(mira, 'POST', '/api/access-requests', { board });
    const path = `/api/boards/${board}/access-requests`;
    const { requests: open } = await aylin.get(path, accessRequestsSchema);
    const answer = `/api/access-requests/${open[0]?.id ?? ''}/answer`;
    return () => aylin.request('POST', answer, { body: { right: 'view' } });
  },
  'POST /api/own-templates': async () => {
    const board = await boardWithNote(aylin);
    return () => saveTemplate(aylin, board);
  },
  'DELETE /api/own-templates/:template (personal)': () => deletionOfTemplate(aylin),
  'DELETE /api/own-templates/:template (of a team)': async () =>
    deletionOfTemplate(aylin, { type: 'team', team: await newTeam() }),
  'DELETE /api/own-templates/:template (of the organization)': () =>
    deletionOfTemplate(mira, { type: 'organization' }),
};
