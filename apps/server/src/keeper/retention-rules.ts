import { limits } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import { endOf } from '../sharing/link-state.ts';
import { eraseLeftTraces } from './left-traces.ts';
import { eraseOldObjects } from './old-objects.ts';
import { discardUnusedBoards } from './unused-boards.ts';
import { noteUnusedPictures } from './unused-pictures.ts';

export interface RetentionRule {
  /** Appears in the record of the run. */
  readonly name: string;
  /**
   * Deletes at most the given number of rows at once and returns how many it were in the end. Fewer than
   * that number mean that nothing is left.
   */
  deleteSome: (database: Database, now: Date, atMost: number) => Promise<number>;
}

/** Periods of the privacy concept. Small portions, so that nobody waits long for a lock. */
export const retentionRules: readonly RetentionRule[] = [
  {
    name: 'boards',
    // Only gives the order, which survives an interruption. Holds the lock of the boards, so that
    // nobody can bring one back at the same moment.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        insert into deletion_order (id, kind, target, board_id, ordered_at)
        select gen_random_uuid(), 'board', due.id, due.id, ${now}::timestamptz
        from (
          select board.id
          from board join organization on organization.id = board.organization_id
          where board.trashed_at
              <= ${now}::timestamptz - make_interval(hours => 24 * organization.trash_days)
            and not exists (
              select from deletion_order as known
              where known.kind = 'board' and known.target = board.id
            )
          limit ${atMost}
          for update of board
        ) as due
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  { name: 'unused_boards', deleteSome: discardUnusedBoards },
  { name: 'objects', deleteSome: eraseOldObjects },
  { name: 'left_traces', deleteSome: eraseLeftTraces },
  {
    name: 'sessions',
    // Finds them by their end and by whose they are, because the keeper cannot read what identifies a
    // session. Only sessions that one person has started in the same millisecond go together.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from session where (expires_at, coalesce(account_id, guest_id)) in (
          select expires_at, coalesce(account_id, guest_id) from session
          where expires_at <= ${now}
          order by expires_at
          limit ${atMost}
        )
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'sign_in_attempts',
    // Like sessions, found by their end alone.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from sign_in_attempt where expires_at in (
          select expires_at from sign_in_attempt where expires_at <= ${now}::timestamptz
          order by expires_at
          limit ${atMost}
        )
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'share_links',
    // Guests, their sessions and the uses of a link disappear with it. Only the id of a guest stays, so
    // that notes still tell that a guest has written them.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        with old as (
          select id from share_link
          where ${endOf('share_link')} <= ${now}::timestamptz - interval '30 days'
          limit ${atMost}
        ), left_behind as (
          insert into former_person (id, kind)
          select guest.id, 'guest' from guest join old on old.id = guest.link_id
          on conflict do nothing
        )
        delete from share_link where id in (select id from old)
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'guest_sessions',
    // The link may still be valid, but nobody has used the session for too long. Counted in hours like the
    // server does, because days are longer or shorter when the clocks change.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from session where guest_id in (
          select session.guest_id from session join guest on guest.id = session.guest_id
          where guest.seen_at <= ${now}::timestamptz - interval '720 hours'
          limit ${atMost}
        )
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'entries',
    // The snapshot has to contain them, otherwise the board would lose changes.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from board_entry using (
          select board_id, entry.seq
          from board_entry as entry join board_snapshot as snapshot using (board_id)
          where entry.created_at < ${now}::timestamptz - interval '168 hours'
            and entry.seq <= snapshot.seq
          limit ${atMost}
        ) as old
        where board_entry.board_id = old.board_id and board_entry.seq = old.seq
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'versions',
    // Those with a name stay. The administration can shorten the period of the others. What people have
    // asked for is counted apart, so that it never drives out what the server has made by itself.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from board_version where id in (
          select id from (
            select version.id, version.created_at,
              row_number() over (
                partition by version.board_id, version.created_by is null
                order by version.created_at desc, version.id
              ) as place,
              ${now}::timestamptz
                - make_interval(hours => 24 * organization.automatic_version_days) as starts_at
            from board_version as version
            join board on board.id = version.board_id
            join organization on organization.id = board.organization_id
            where version.kind <> 'named'
          ) as unnamed
          where created_at < starts_at or place > ${limits.automaticVersions}
          limit ${atMost}
        )
        -- Checked again, because somebody may give the version a name at this moment.
        and kind <> 'named'
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'visits',
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from board_visit where (account_id, board_id) in (
          select account_id, board_id from board_visit
          where visited_at < ${now}::timestamptz - interval '90 days'
          limit ${atMost}
        )
        -- Checked again, because the person may open the board at this moment.
        and visited_at < ${now}::timestamptz - interval '90 days'
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'comments',
    // As long as deleted objects. Until then, whoever has deleted a comment can bring it back.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from comment where id in (
          select comment.id
          from comment
          join comment_thread as thread on thread.id = comment.thread_id
          join board on board.id = thread.board_id
          join organization on organization.id = board.organization_id
          where comment.deleted_at
            < ${now}::timestamptz - make_interval(hours => 24 * organization.deleted_object_days)
          limit ${atMost}
        )
        -- Checked again, because somebody may bring the comment back at this moment.
        and deleted_at < ${now}::timestamptz - interval '1 day'
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'comment_threads',
    // Of which every comment is gone.
    deleteSome: async (database: Database, _now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from comment_thread where id in (
          select id from comment_thread as thread
          where not exists (select from comment where comment.thread_id = thread.id)
          limit ${atMost}
        )
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'notifications',
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from notification where id in (
          select id from notification
          where created_at < ${now}::timestamptz - interval '90 days'
          limit ${atMost}
        )
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'sent_mails',
    // The limits look back 24 hours. A place without a mail that waits is left over.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from sent_mail where mail_id in (
          select mail_id from sent_mail
          where sent_at <= ${now}::timestamptz - interval '24 hours'
            or (sent_at is null and not exists (
              select from outgoing_mail where outgoing_mail.id = sent_mail.mail_id
            ))
          limit ${atMost}
        )
        -- Checked again, because a mail may have arrived at this moment.
        and (sent_at is null or sent_at <= ${now}::timestamptz - interval '24 hours')
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'audit_events',
    // The database checks the same periods again with its own clock.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from audit_event where id in (
          select id from audit_event
          where happened_at < ${now}::timestamptz - make_interval(
              months => (select max(audit_months) from organization)
            )
            or (
              action in ('sign_in', 'sign_in_failed')
              and happened_at < ${now}::timestamptz - interval '90 days'
            )
          limit ${atMost}
        )
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  { name: 'removed_texts', deleteSome: deleteOldTexts('removed_text') },
  // The same while their objects are hidden.
  { name: 'withheld_texts', deleteSome: deleteOldTexts('withheld_text') },
  {
    name: 'access_requests',
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from access_request where id in (
          select id from access_request
          where asked_at < ${now}::timestamptz - interval '14 days'
          limit ${atMost}
        )
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'invitation_counts',
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from invitation_count where account_id in (
          select account_id from invitation_count
          where counted_from <= ${now}::timestamptz - interval '1 hour'
          limit ${atMost}
        )
        -- Checked again, because the person may begin to invite again at this moment.
        and counted_from <= ${now}::timestamptz - interval '1 hour'
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'admin_visits',
    // The audit log keeps who has looked at the board and why.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from admin_visit where (board_id, account_id) in (
          select board_id, account_id from admin_visit
          where until <= ${now}::timestamptz
          limit ${atMost}
        )
        -- Checked again, because somebody may give a reason again at this moment.
        and until <= ${now}::timestamptz
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  {
    name: 'creation_keys',
    // Recognises a repeated request. Nothing else needs to know when a board was created.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows: ofBoards } = await sql`
        update board set creation_key = null, creation_key_at = null where id in (
          select id from board
          where creation_key_at < ${now}::timestamptz - interval '24 hours'
          limit ${atMost}
        )
      `.execute(database);
      const { numAffectedRows: ofTemplates } = await sql`
        update template set creation_key = null where id in (
          select id from template
          where creation_key is not null
            and created_at < ${now}::timestamptz - interval '24 hours'
          limit ${atMost - Number(ofBoards)}
        )
      `.execute(database);
      return Number(ofBoards) + Number(ofTemplates);
    },
  },
  {
    name: 'recovery_records',
    // Longer than any backup is kept. Usually the backup has taken them away long before.
    deleteSome: async (database: Database, now: Date, atMost: number): Promise<number> => {
      const { numAffectedRows } = await sql`
        delete from recovery_record where id in (
          select id from recovery_record
          where happened_at < ${now}::timestamptz - interval '40 days'
          limit ${atMost}
        )
      `.execute(database);
      return Number(numAffectedRows);
    },
  },
  // Last, so that it sees what the others have deleted. Only takes note.
  { name: 'unused_pictures', deleteSome: noteUnusedPictures },
];

/** Texts stay as long as deleted objects. The administration can shorten the period. */
function deleteOldTexts(table: 'removed_text' | 'withheld_text'): RetentionRule['deleteSome'] {
  return async (database, now, atMost) => {
    const { numAffectedRows } = await sql`
      delete from ${sql.table(table)} as removed using (
        select candidate.board_id, candidate.object_id, candidate.field, period.starts_at
        from ${sql.table(table)} as candidate
        join board on board.id = candidate.board_id
        join organization on organization.id = board.organization_id
        cross join lateral (
          select ${now}::timestamptz
            - make_interval(hours => 24 * organization.deleted_object_days) as starts_at
        ) as period
        where candidate.removed_at < period.starts_at
        limit ${atMost}
      ) as old
      where removed.board_id = old.board_id
        and removed.object_id = old.object_id
        and removed.field = old.field
        -- Checked again, because the same row may be removed again at this moment.
        and removed.removed_at < old.starts_at
    `.execute(database);
    return Number(numAffectedRows);
  };
}
