import { Socket } from 'node:net';
import { Kysely, PostgresDialect, type Transaction } from 'kysely';
import { Pool, types } from 'pg';
import type { AccessTables } from '../access/tables.ts';
import type { AccountPictureTables } from '../account-pictures/tables.ts';
import type { AdministrationTables } from '../administration/tables.ts';
import type { AuditTables } from '../audit/tables.ts';
import type { DocumentTables } from '../document/tables.ts';
import type { EventTables } from '../events/tables.ts';
import type { HistoryTables } from '../history/tables.ts';
import type { IdentityTables } from '../identity/tables.ts';
import type { KeeperTables } from '../keeper/tables.ts';
import type { MailTables } from '../mail/tables.ts';
import type { MediaTables } from '../media/tables.ts';
import type { ObjectInfoTables } from '../object-info/tables.ts';
import type { NotificationTables } from '../notifications/tables.ts';
import type { TalkTables } from '../talk/tables.ts';
import type { RoundTables } from '../rounds/tables.ts';
import type { ReactionTables } from '../reactions/tables.ts';
import type { ReportTables } from '../reports/tables.ts';
import type { SharingTables } from '../sharing/tables.ts';
import type { RecoveryTables } from '../recovery/tables.ts';
import type { RequestTables } from '../requests/tables.ts';
import type { SearchTables } from '../search/tables.ts';
import type { TeamTables } from '../teams/tables.ts';
import type { TemplateTables } from '../templates/tables.ts';
import type { VoteTables } from '../votes/tables.ts';
import type { WithheldTables } from '../withheld/tables.ts';
import type { WorkshopTables } from '../workshop/tables.ts';
import type { WorkspaceTables } from '../workspace/tables.ts';
import { isConnectionLoss } from './connection-loss.ts';
import { RenewingPool } from './renewing-pool.ts';

/** Tables by name. Each module describes its own. */
export type Tables = IdentityTables &
  AccountPictureTables &
  AccessTables &
  AdministrationTables &
  WorkspaceTables &
  DocumentTables &
  MediaTables &
  RoundTables &
  WorkshopTables &
  VoteTables &
  TalkTables &
  NotificationTables &
  MailTables &
  ObjectInfoTables &
  ReactionTables &
  WithheldTables &
  ReportTables &
  RequestTables &
  SearchTables &
  TeamTables &
  TemplateTables &
  AuditTables &
  SharingTables &
  KeeperTables &
  RecoveryTables &
  HistoryTables &
  EventTables;

export type Database = Kysely<Tables>;
export type DatabaseTransaction = Transaction<Tables>;

/** The database ends every statement and every idle transaction earlier than that. */
const longestSilenceMs = 20_000;

export function createPool(databaseUrl: string, silenceMs = longestSilenceMs): Pool {
  return new Pool({
    connectionString: databaseUrl,
    max: 20,
    connectionTimeoutMillis: 3000,
    stream: () => socketEndingAfter(silenceMs),
    statement_timeout: 15_000,
    idle_in_transaction_session_timeout: 15_000,
    types: {
      // Numbers of entries stay far below the limit of exact integers.
      getTypeParser: (type, format): unknown =>
        type === types.builtins.INT8 ? Number : types.getTypeParser(type, format),
    },
  });
}

/** Whoever waits for an answer on a connection that was cut without a word would wait for ever. */
function socketEndingAfter(silenceMs: number): Socket {
  const socket = new Socket();
  socket.setTimeout(silenceMs, () => {
    socket.destroy(new Error('Connection terminated after a long silence'));
  });
  return socket;
}

export function connect(databaseUrl: string, pool = createPool(databaseUrl)): Database {
  const renewing = new RenewingPool(pool);
  return new Kysely<Tables>({
    dialect: new PostgresDialect({ pool: renewing }),
    log: (event) => {
      if (event.level === 'error' && isConnectionLoss(event.error)) renewing.noteLoss();
    },
  });
}
