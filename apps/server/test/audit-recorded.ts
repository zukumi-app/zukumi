import type { RecordedAction } from '@zukumi/model/service';
import type { TestServer } from './support/server.ts';

/**
 * Every route that changes something and leaves an entry in the audit log. Brackets tell requests of one
 * route apart.
 */
export const recorded: Readonly<Record<string, RecordedAction | readonly RecordedAction[]>> = {
  'POST /auth/demo': 'sign_in',

  'PATCH /api/organization': 'organization.changed',
  'PATCH /api/organization/accounts/:account': 'account.role_changed',
  'PUT /api/organization/accounts/:account/block': 'account.blocked',
  'DELETE /api/organization/accounts/:account/block': 'account.unblocked',
  'POST /api/organization/accounts/:account/deletion': 'account.deletion_ordered',
  'DELETE /api/organization/accounts/:account/deletion': 'account.deletion_cancelled',
  'DELETE /api/organization/accounts/:account/links': 'link.revoked',
  'POST /api/organization/accounts/:account/handover': 'board.owner_changed',

  'POST /api/teams': 'team.created',
  'DELETE /api/teams/:team': 'team.deleted',
  'PUT /api/teams/:team/members/:account': 'team.member_changed',
  'DELETE /api/teams/:team/members/:account': 'team.member_changed',
  'DELETE /api/teams/:team/members/:account (with rights of their own)': [
    'team.member_changed',
    'team.rights_removed',
  ],
  'DELETE /api/projects/:project': 'project.deleted',
  'PUT /api/projects/:project/access/:account': 'project.access_changed',
  'DELETE /api/projects/:project/access/:account': 'project.access_changed',

  'DELETE /api/own-templates/:template (of a team)': 'template.deleted',
  'DELETE /api/own-templates/:template (of the organization)': 'template.deleted',

  'POST /api/access-requests/:request/answer': 'board.access_changed',
  'POST /api/boards/:board/reason': 'board.opened_with_reason',
  'PATCH /api/boards/:board/access': 'board.default_changed',
  'PUT /api/boards/:board/access/:account': 'board.access_changed',
  'DELETE /api/boards/:board/access/:account': 'board.access_changed',
  'POST /api/boards/:board/invitations': 'board.access_changed',
  'PATCH /api/boards/:board (who may export)': 'board.export_changed',
  'DELETE /api/boards/:board/guests/:guest': 'board.guest_removed',
  'POST /api/boards/:board/links': 'link.created',
  // The former one and the one that takes its place.
  'POST /api/boards/:board/links/:link/replace': ['link.created', 'link.replaced'],
  'PUT /api/boards/:board/links/:link': 'link.changed',
  'DELETE /api/boards/:board/links/:link': 'link.revoked',
  'PUT /api/boards/:board/place': 'board.place_changed',
  'DELETE /api/boards/:board/versions/:version': 'board.version_deleted',
  'POST /api/boards/:board/deleted/erase': 'board.objects_erased',
  'POST /api/boards/:board/erase': 'board.erased',
};

/** Every other route that is not only for reading, by the reason why it leaves no entry. */
export const notRecorded: Readonly<Record<string, readonly string[]>> = {
  'concerns only the person': [
    'POST /auth/logout',
    'POST /auth/logout-all',
    'PATCH /api/me/preferences',
    'PUT /api/me/notifications/read',
    'PUT /api/boards/:board/visit',
    'PUT /api/boards/:board/favorite',
    'DELETE /api/boards/:board/favorite',
    'PUT /api/boards/:board/comments/:thread/read',
  ],
  'changes nothing': [
    'POST /api/invitations',
    'POST /api/organization/domains-check',
    'POST /api/problems',
    'POST /api/boards/place/preview',
    'POST /api/boards/:board/place/preview',
    'POST /api/boards/:board/rounds/preview',
  ],
  'uses a link that is in the log, or asks for something whose answer will be': [
    'POST /api/invitations/accept',
    'POST /api/guest',
    'POST /api/access-requests',
  ],
  'gives nobody else a right and takes none away': [
    'POST /api/boards',
    'POST /api/boards/:board/copies',
    'PATCH /api/teams/:team',
    'PUT /api/teams/:team/logo',
    'DELETE /api/teams/:team/logo',
    'POST /api/teams/:team/projects',
    'PATCH /api/projects/:project',
    'PATCH /api/boards/:board (the name)',
    'POST /api/own-templates',
  ],
  'takes a copy from nobody but the person': ['DELETE /api/own-templates/:template (personal)'],
  'can be taken back, only deleting for good is recorded': [
    'POST /api/boards/:board/trash',
    'DELETE /api/boards/:board/trash',
  ],
  'is work on the board, which the log leaves out on purpose': [
    'POST /api/boards/:board/comments',
    'POST /api/boards/:board/comments/:thread',
    'PATCH /api/boards/:board/comments/:thread/:comment',
    'DELETE /api/boards/:board/comments/:thread/:comment',
    'POST /api/boards/:board/comments/:thread/:comment/restore',
    'PUT /api/boards/:board/comments/:thread/resolved',
    'PUT /api/boards/:board/reactions/:object',
    'DELETE /api/boards/:board/reactions/:object',
    'POST /api/boards/:board/reactions/clear',
    'DELETE /api/boards/:board/reactions/clear/:step',
    'PUT /api/boards/:board/media/:picture',
    'POST /api/boards/:board/templates/:template',
    'POST /api/boards/:board/own-templates/:template',
    'POST /api/boards/:board/versions',
    'PATCH /api/boards/:board/versions/:version',
    'POST /api/boards/:board/versions/:version/restore',
    'POST /api/boards/:board/reports',
    'DELETE /api/boards/:board/reports/:report',
    'POST /api/boards/:board/frames/:frame/hide',
    'POST /api/boards/:board/frames/:frame/show',
    'POST /api/boards/:board/objects/:object/hide',
    'POST /api/boards/:board/objects/:object/show',
    'PATCH /api/boards/:board/workshop',
    'PUT /api/boards/:board/workshop/timer',
    'DELETE /api/boards/:board/workshop/timer',
    'POST /api/boards/:board/workshop/time',
    'PUT /api/boards/:board/workshop/agenda',
    'POST /api/boards/:board/workshop/agenda/next',
    'PUT /api/boards/:board/workshop/presenter-notes/:frame',
    // Guests named here may lead the workshop. Their access to the board stays the same.
    'PUT /api/boards/:board/workshop/facilitators',
    'PUT /api/boards/:board/workshop/moderator',
    'POST /api/boards/:board/workshop/moderator/request',
    'POST /api/boards/:board/workshop/finish',
    'POST /api/boards/:board/rounds',
    'POST /api/boards/:board/rounds/:round/late',
    'PUT /api/boards/:board/rounds/:round/done',
    'DELETE /api/boards/:board/rounds/:round/done',
    'POST /api/boards/:board/rounds/:round/reveal',
    'POST /api/boards/:board/rounds/:round/continue',
    'POST /api/boards/:board/votes',
    'POST /api/boards/:board/votes/:vote/close',
    'PUT /api/boards/:board/votes/:vote/choices/:object',
    'PUT /api/boards/:board/votes/:vote/done',
    'DELETE /api/boards/:board/votes/:vote/done',
  ],
};

/** Without what tells several requests of one route apart. */
export const routesOf = (names: readonly string[]): string[] =>
  [...new Set(names.map((name) => name.replace(/ \(.*\)$/, '')))].toSorted();

export const expectedActions = (name: string): readonly string[] => [recorded[name] ?? []].flat();

export interface Outcome {
  readonly isDone: boolean;
  /** Of the entries the request has left in the log, by name. */
  readonly actions: readonly string[];
}

/** Compares the log before and after, because preparing a request leaves entries as well. */
export async function outcomeOf(
  { database }: TestServer,
  ask: () => Promise<{ readonly status: number }>,
): Promise<Outcome> {
  const entries = () => database.selectFrom('audit_event').select(['id', 'action']).execute();
  const known = new Set((await entries()).map(({ id }) => id));
  const { status } = await ask();
  const added = (await entries()).filter(({ id }) => !known.has(id));
  return { isDone: status < 300, actions: added.map(({ action }) => action).toSorted() };
}
