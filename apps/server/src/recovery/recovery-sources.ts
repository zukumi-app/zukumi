export interface RecoverySource {
  /** Columns that identify a row. */
  readonly key: readonly string[];
  /** Columns whose new values are noted when they change. */
  readonly columns: readonly string[];
  /**
   * Only where new rows are noted as well: the tables each part of the key leads to. Without its board or
   * its person, a row is of no use.
   */
  readonly leadsTo?: Readonly<Record<string, readonly string[]>>;
}

const boards = ['board'];
const accounts = ['account'];

/** Tables whose deletions and rights are noted for the time after a recovery. */
export const recoverySources: Readonly<Record<string, RecoverySource>> = {
  account: { key: ['id'], columns: ['role', 'blocked_at', 'deletion_at'] },
  board: {
    key: ['id'],
    columns: [
      'owner_id',
      'team_id',
      'project_id',
      'member_default',
      'export_right',
      'author_display',
      'trashed_at',
      'moderation',
    ],
  },
  board_access: {
    key: ['board_id', 'account_id'],
    columns: ['access_right'],
    leadsTo: { board_id: boards, account_id: accounts },
  },
  board_facilitator: {
    key: ['board_id', 'person_id'],
    columns: [],
    leadsTo: { board_id: boards, person_id: ['account', 'guest'] },
  },
  board_version: { key: ['id'], columns: [] },
  comment: { key: ['id'], columns: ['deleted_at', 'deleted_by'] },
  guest: { key: ['id'], columns: ['removed_at'] },
  organization: {
    key: ['id'],
    columns: [
      'allowed_domains',
      'allows_guests',
      'allows_hiding_pointer',
      'automatic_version_days',
      'deleted_object_days',
      'highest_link_right',
      'longest_link_days',
      'plugins',
      'trash_days',
    ],
  },
  project: { key: ['id'], columns: [] },
  project_access: {
    key: ['project_id', 'account_id'],
    columns: ['access_right'],
    leadsTo: { project_id: ['project'], account_id: accounts },
  },
  round: { key: ['id'], columns: ['shown_at'] },
  share_link: {
    key: ['id'],
    columns: [
      'access_right',
      'expires_at',
      'view_only_from',
      'unused_until',
      'revoked_at',
      'replaced_at',
    ],
  },
  team: { key: ['id'], columns: [] },
  team_member: { key: ['team_id', 'account_id'], columns: ['role'] },
  template: { key: ['id'], columns: [] },
  vote: { key: ['id'], columns: ['closed_at'] },
};

const withBoard = 'Goes with its board, and single changes are contents like others.';
const withPerson = 'Belongs to one person and gives nobody access.';
const byPeriod = 'Its period ends again by itself.';

/** Why the other tables are not. A test compares both lists with the database. */
export const withoutRecovery: Readonly<Record<string, string>> = {
  access_request: byPeriod,
  account_picture: 'The provider gives it again with the next sign-in.',
  admin_visit: byPeriod,
  agenda_step: withBoard,
  audit_event: 'Nobody can delete an entry before its period is over.',
  board_entry: withBoard,
  board_event: withBoard,
  board_snapshot: withBoard,
  board_text: withBoard,
  board_text_outdated: withBoard,
  board_visit: withPerson,
  comment_read: withPerson,
  comment_thread: withBoard,
  deleted_object: withBoard,
  deletion_order: 'Only orders to erase objects are noted, by a trigger of their own.',
  favorite: withPerson,
  former_person: 'Never deleted.',
  hidden_note: 'Goes with its round. Whether a note is deleted is noted, by a trigger of its own.',
  invitation_count: byPeriod,
  kysely_migration: 'Belongs to the structure.',
  kysely_migration_lock: 'Belongs to the structure.',
  media: withBoard,
  note_reaction: withBoard,
  notification: withPerson,
  object_info: withBoard,
  outgoing_mail: 'Stays out of backups, so that no old mail goes out after a recovery.',
  preference: withPerson,
  presenter_note: withPerson,
  provider_grant: 'Goes with its session.',
  recovery_record: 'Is the list itself.',
  removed_text: withBoard,
  report: withBoard,
  retention_run: 'Only numbers.',
  round_done: 'Goes with its round.',
  sent_mail: 'Stays out of backups, and the limits begin anew.',
  session: 'All sessions end with a recovery.',
  share_link_use: withPerson,
  sign_in_attempt: byPeriod,
  team_logo: 'Goes with its team, and single changes are contents like others.',
  template_media: 'Goes with its template.',
  vote_choice: 'Goes when the vote is closed.',
  vote_done: 'Goes when the vote is closed.',
  withheld_object: withBoard,
  withheld_part: 'What somebody has hidden since the backup is visible again. The guide says so.',
  withheld_text: withBoard,
  workshop: 'Every opening for editing ends with a recovery. The rest goes with its board.',
};
