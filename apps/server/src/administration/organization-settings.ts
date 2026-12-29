import { Injectable } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import {
  auditValueSchema,
  settingNames,
  type AccountsOutside,
  type AuditValue,
  type DomainsCheck,
  type Organization,
  type OrganizationPatch,
  type OrganizationSettings,
  type SettingName,
} from '@zukumi/model/service';
import { sql, type Selectable } from 'kysely';
import { raiseAccessVersions } from '../access/access-versions.ts';
import { isInDomains } from '../access/allowed-domains.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database, Tables } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { AdministrativeChange } from './administrative-change.ts';
import { Inject } from '../inject.ts';

type OrganizationRow = Selectable<Tables['organization']>;

const dayMs = 24 * 60 * 60 * 1000;

const columns = {
  name: 'name',
  defaultLanguage: 'default_language',
  allowedDomains: 'allowed_domains',
  allowsGuests: 'allows_guests',
  longestLinkDays: 'longest_link_days',
  highestLinkRight: 'highest_link_right',
  'retention.trashDays': 'trash_days',
  'retention.deletedObjectDays': 'deleted_object_days',
  'retention.automaticVersionDays': 'automatic_version_days',
  'quotas.boardObjects': 'board_objects',
  'quotas.boardMegabytes': 'board_megabytes',
  'quotas.organizationMegabytes': 'organization_megabytes',
} as const satisfies Record<SettingName, keyof OrganizationRow>;

@Injectable()
export class OrganizationSettingsStore {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly changes: AdministrativeChange;
  private readonly audit: AuditLog;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(AdministrativeChange) changes: AdministrativeChange,
    @Inject(AuditLog) audit: AuditLog,
  ) {
    this.database = database;
    this.clock = clock;
    this.changes = changes;
    this.audit = audit;
  }

  async of(organization: Id, database: Database = this.database): Promise<Organization> {
    const row = await database
      .selectFrom('organization')
      .selectAll()
      .where('id', '=', organization)
      .executeTakeFirstOrThrow();
    const longerLinks = await this.countLongerLinks(row, database);
    return { ...toSettings(row), version: row.version, longerLinks };
  }

  /** A shorter limit applies to new links only, so the administration has to see what is left. */
  private async countLongerLinks(
    { id, longest_link_days: days }: OrganizationRow,
    database: Database,
  ): Promise<number> {
    const limit = new Date(this.clock.now().getTime() + days * dayMs);
    const { count } = await database
      .selectFrom('share_link as link')
      .innerJoin('board', 'board.id', 'link.board_id')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .where('board.organization_id', '=', id)
      .where('link.revoked_at', 'is', null)
      // Viewing afterwards does not count.
      .where(({ fn }) => fn.coalesce('link.view_only_from', 'link.expires_at'), '>', limit)
      .executeTakeFirstOrThrow();
    return count;
  }

  /** Accounts that a list of domains would leave outside. Blocked ones have no access anyway. */
  async countOutside(organization: Id, { allowedDomains }: DomainsCheck): Promise<AccountsOutside> {
    if (allowedDomains.length === 0) return { accounts: 0 };
    const isInside = isInDomains(sql.ref('account.email'), sql`${allowedDomains}::text[]`);
    return this.database
      .selectFrom('account')
      .select(({ fn }) => fn.countAll<number>().as('accounts'))
      .where('organization_id', '=', organization)
      .where('blocked_at', 'is', null)
      .where(sql<boolean>`not ${isInside}`)
      .executeTakeFirstOrThrow();
  }

  /** Records every setting that gets another value, each on its own. */
  async change(
    session: Session,
    knownVersion: number,
    patch: OrganizationPatch,
  ): Promise<Organization> {
    const { organization, person } = session;
    return this.changes.run(session, async (transaction) => {
      const before = await this.of(organization, transaction);
      if (before.version !== knownVersion) throw new ProblemException('version_mismatch');
      const old = new Map(valuesOf(before));
      const changed = valuesOf(patch).filter(
        ([setting, value]) => JSON.stringify(value) !== JSON.stringify(old.get(setting)),
      );
      if (changed.length === 0) return before;

      await transaction
        .updateTable('organization')
        .set((builder) => ({
          ...Object.fromEntries(changed.map(([setting, value]) => [columns[setting], value])),
          version: builder('version', '+', 1),
        }))
        .where('id', '=', organization)
        .execute();
      if (changed.some(([setting]) => settingsOfLinks.includes(setting))) {
        await raiseAccessVersions(transaction, (board) =>
          board.and([
            board('board.organization_id', '=', organization),
            board('board.id', 'in', board.selectFrom('share_link').select('share_link.board_id')),
          ]),
        );
      }
      for (const [setting, value] of changed) {
        await this.audit.record(transaction, {
          actor: person.id,
          action: 'organization.changed',
          target: { type: 'organization', id: organization },
          before: recorded(setting, old.get(setting)),
          after: recorded(setting, value),
        });
      }
      return this.of(organization, transaction);
    });
  }
}

/** Settings that change what people may do who came through a link. */
const settingsOfLinks: readonly SettingName[] = ['allowsGuests', 'highestLinkRight'];

type SettingValue = OrganizationSettings[Exclude<
  keyof OrganizationSettings,
  'retention' | 'quotas'
>];

function valuesOf({
  retention = {},
  quotas = {},
  ...single
}: OrganizationPatch): [SettingName, SettingValue][] {
  const values: Record<string, SettingValue> = {
    ...single,
    ...withPrefix('retention', retention),
    ...withPrefix('quotas', quotas),
  };
  return settingNames.flatMap((setting) => {
    const value = values[setting];
    return value === undefined ? [] : [[setting, value]];
  });
}

function withPrefix(prefix: string, values: Record<string, number>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [`${prefix}.${key}`, value]),
  );
}

/** The name and the domains are free text, which the log never contains. */
function recorded(setting: SettingName, value: SettingValue | undefined): AuditValue {
  const isText = setting === 'name' || setting === 'allowedDomains';
  return auditValueSchema.parse({ setting, value: isText ? null : value });
}

function toSettings(row: OrganizationRow): OrganizationSettings {
  return {
    name: row.name,
    defaultLanguage: row.default_language,
    allowedDomains: row.allowed_domains,
    allowsGuests: row.allows_guests,
    longestLinkDays: row.longest_link_days,
    highestLinkRight: row.highest_link_right,
    retention: {
      trashDays: row.trash_days,
      deletedObjectDays: row.deleted_object_days,
      automaticVersionDays: row.automatic_version_days,
    },
    quotas: {
      boardObjects: row.board_objects,
      boardMegabytes: row.board_megabytes,
      organizationMegabytes: row.organization_megabytes,
    },
  };
}
