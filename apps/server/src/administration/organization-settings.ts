import { Injectable } from '@nestjs/common';
import { recordOf, type Id } from '@zukumi/model';
import {
  auditValueSchema,
  laterSettingNameSchema,
  pluginNames,
  pluginSettingNames,
  settingNames,
  type AccountsOutside,
  type DomainsCheck,
  type Organization,
  type OrganizationPatch,
  type OrganizationSettings,
  type PluginSettingName,
  type SettingName,
} from '@zukumi/model/service';
import { sql, type Selectable } from 'kysely';
import { raiseAccessVersions } from '../access/access-versions.ts';
import { isInDomains } from '../access/allowed-domains.ts';
import type { RecordedValue } from '../audit/audit-event.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database, Tables } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { AdministrativeChange } from './administrative-change.ts';
import { Inject } from '../inject.ts';
import { endOf } from '../sharing/link-state.ts';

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
  allowsHidingPointer: 'allows_hiding_pointer',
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
    const now = this.clock.now();
    const limit = new Date(now.getTime() + days * dayMs);
    const { count } = await database
      .selectFrom('share_link as link')
      .innerJoin('board', 'board.id', 'link.board_id')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .where('board.organization_id', '=', id)
      .where('link.revoked_at', 'is', null)
      .where(endOf('link'), '>', now)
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

      await store(transaction, organization, changed);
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

type StoredSetting = SettingName | PluginSettingName;

/** Settings that change what people may do who came through a link. */
const settingsOfLinks: readonly StoredSetting[] = ['allowsGuests', 'highestLinkRight'];

type SettingValue = OrganizationSettings[Exclude<
  keyof OrganizationSettings,
  'retention' | 'quotas' | 'plugins'
>];

const isColumn = (setting: StoredSetting): setting is SettingName => setting in columns;

async function store(
  transaction: Database,
  organization: Id,
  changed: readonly [StoredSetting, SettingValue][],
): Promise<void> {
  const { plugins } = await transaction
    .selectFrom('organization')
    .select('plugins')
    .where('id', '=', organization)
    .executeTakeFirstOrThrow();
  await transaction
    .updateTable('organization')
    .set((builder) => ({
      ...Object.fromEntries(
        changed.flatMap(([setting, value]) =>
          isColumn(setting) ? [[columns[setting], value]] : [],
        ),
      ),
      plugins: switched(plugins, new Map(changed)),
      version: builder('version', '+', 1),
    }))
    .where('id', '=', organization)
    .execute();
}

/** Names this version does not know stay as they are. */
function switched(
  before: readonly string[],
  changed: ReadonlyMap<StoredSetting, SettingValue>,
): string[] {
  const choices = pluginNames.map((name) => [name, changed.get(`plugins.${name}`)] as const);
  const isUntouched = (name: string): boolean =>
    choices.every(([chosen, isOn]) => chosen !== name || isOn === undefined);
  return [
    ...before.filter(isUntouched),
    ...choices.flatMap(([name, isOn]) => (isOn === true ? [name] : [])),
  ];
}

function valuesOf({
  retention = {},
  quotas = {},
  plugins = {},
  ...single
}: OrganizationPatch): [StoredSetting, SettingValue][] {
  const values: Record<string, SettingValue> = {
    ...single,
    ...withPrefix('retention', retention),
    ...withPrefix('quotas', quotas),
    ...withPrefix('plugins', plugins),
  };
  return [...settingNames, ...pluginSettingNames].flatMap((setting) => {
    const value = values[setting];
    return value === undefined ? [] : [[setting, value]];
  });
}

function withPrefix(
  prefix: string,
  values: Record<string, number | boolean>,
): Record<string, number | boolean> {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [`${prefix}.${key}`, value]),
  );
}

/** The name and the domains are free text, which the log never contains. */
function recorded(setting: StoredSetting, value: SettingValue | undefined): RecordedValue {
  const later = laterSettingNameSchema.safeParse(setting);
  if (later.success) return { laterSetting: later.data, value: value === true };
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
    allowsHidingPointer: row.allows_hiding_pointer,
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
    plugins: recordOf(pluginNames, (name) => row.plugins.includes(name)),
  };
}
