import { z } from 'zod';
import { idSchema, languageSchema, lineSchema } from './base.ts';
import { pageSchema, personRefSchema } from './http.ts';
import { limits } from './limits.ts';
import {
  pluginSettingNames,
  pluginSettingsPatchSchema,
  pluginSettingsSchema,
  type PluginSettings,
} from './plugins.ts';
import { rightSchema, roleSchema, type Role } from './rights.ts';
import { linkRightSchema, longestLinkDays, longestLinkDaysInOldTabs } from './sharing.ts';
import { keysOf } from './typed-object.ts';
import { teamSchema } from './workspace.ts';
import { accessReasonSchema } from './workspace-management.ts';

// Settings of the organization

const domainSchema = z
  .string()
  .max(253)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);

/**
 * The highest value of each number is also its default. The administration can only lower it. Links can
 * be valid for longer than old tabs understand.
 */
export const organizationSettingsSchema = z.strictObject({
  name: lineSchema(limits.organizationNameCharacters).min(1),
  defaultLanguage: languageSchema,
  /** Whose accounts may get access and become members. All of them if the list is empty. */
  allowedDomains: z.array(domainSchema).max(limits.allowedDomains),
  allowsGuests: z.boolean(),
  longestLinkDays: z.int().min(1).max(longestLinkDaysInOldTabs),
  highestLinkRight: linkRightSchema,
  retention: z.strictObject({
    trashDays: z.int().min(1).max(30),
    deletedObjectDays: z.int().min(1).max(30),
    automaticVersionDays: z.int().min(7).max(30),
  }),
  quotas: z.strictObject({
    boardObjects: z.int().min(1).max(limits.objectsPerBoard),
    boardMegabytes: z.int().min(1).max(limits.mediaMegabytesPerBoard),
    organizationMegabytes: z.int().min(1).max(20_480),
  }),
});

/** What later versions have added. Tabs and servers of version 0.2.0 would refuse it. */
const laterSettings = {
  /** Whether people may keep the place of their pointer from others. */
  allowsHidingPointer: z.boolean(),
};
export type OrganizationSettings = z.infer<typeof organizationSettingsSchema> &
  z.infer<z.ZodObject<typeof laterSettings>> & { plugins: PluginSettings };

export const organizationSchema = organizationSettingsSchema.extend({
  version: z.int(),
  /** Links in use that stay valid for longer than new ones may. */
  longerLinks: z.int().min(0),
});

const { retention, quotas, ...single } = organizationSettingsSchema.shape;
export const organizationPatchSchema = z
  .strictObject({ ...single, retention: retention.exactPartial(), quotas: quotas.exactPartial() })
  .exactPartial();

export const linkDaysSchema = z.int().min(1).max(longestLinkDays);
/** The same with the whole range for links, for tabs that ask for it. */
export const currentOrganizationSchema = organizationSchema.extend({
  longestLinkDays: linkDaysSchema,
});
/** The same with the later settings too, for tabs that ask for them. */
export const completeOrganizationSchema = currentOrganizationSchema.extend({
  // An instance that is still older allows it to everybody.
  allowsHidingPointer: laterSettings.allowsHidingPointer.default(true),
  plugins: pluginSettingsSchema,
});
export type Organization = z.infer<typeof completeOrganizationSchema>;
export const organizationChangeSchema = organizationPatchSchema.extend({
  longestLinkDays: linkDaysSchema.exactOptional(),
  allowsHidingPointer: laterSettings.allowsHidingPointer.exactOptional(),
  plugins: pluginSettingsPatchSchema.exactOptional(),
});
export type OrganizationPatch = z.infer<typeof organizationChangeSchema>;

/** Asked before the list is saved. */
export const domainsCheckSchema = organizationSettingsSchema.pick({ allowedDomains: true });
export type DomainsCheck = z.infer<typeof domainsCheckSchema>;

/** How many accounts would keep what they have, but get nothing new. */
export const accountsOutsideSchema = z.object({ accounts: z.int().min(0) });
export type AccountsOutside = z.infer<typeof accountsOutsideSchema>;

const firstSettingNames = [
  'name',
  'defaultLanguage',
  'allowedDomains',
  'allowsGuests',
  'longestLinkDays',
  'highestLinkRight',
  'retention.trashDays',
  'retention.deletedObjectDays',
  'retention.automaticVersionDays',
  'quotas.boardObjects',
  'quotas.boardMegabytes',
  'quotas.organizationMegabytes',
] as const;
/** Tabs of version 0.2.0 would refuse a page of the audit log that names them as a value. */
export const laterSettingNameSchema = z.enum([...keysOf(laterSettings), ...pluginSettingNames]);
export type LaterSettingName = z.infer<typeof laterSettingNameSchema>;
/** Those of the form. The plugins have a page of their own. */
export const settingNames = [...firstSettingNames, ...keysOf(laterSettings)] as const;
export type SettingName = (typeof settingNames)[number];

// Accounts

export const accountRowSchema = z.object({
  person: personRefSchema,
  email: z.string().nullable(),
  role: roleSchema,
  state: z.enum(['active', 'blocked', 'deleting']),
  /** From then on the deletion cannot be taken back. */
  deletionAt: z.iso.datetime().nullable(),
  /** Blocked for so long that somebody should decide what becomes of it. Older servers do not say. */
  isBlockedForLong: z.boolean().default(false),
  /** A group at the provider names the administrators. Older servers know no such group. */
  hasProvidedAdmins: z.boolean().default(false),
  /** Whoever may still sign in at the provider gets a new account after the deletion. */
  comesFromProvider: z.boolean().default(false),
});
export type AccountRow = z.infer<typeof accountRowSchema>;

/**
 * Whether only the group at the provider may make this change, if there is one. It never touches owners,
 * so becoming one is decided here.
 */
export function isProvidedChange(from: Role, to: Role): boolean {
  return to === 'admin' || (from === 'admin' && to !== 'owner');
}

export const accountPageSchema = pageSchema(accountRowSchema);

export const roleChangeSchema = z.strictObject({ role: roleSchema });
export type RoleChange = z.infer<typeof roleChangeSchema>;

/** How many boards others lose, as confirmed. If one has been added since, somebody has to ask again. */
export const deletionOrderSchema = z.strictObject({ boardsUsedByOthers: z.int().min(0) });
export type DeletionOrder = z.infer<typeof deletionOrderSchema>;

export const orderedDeletionSchema = z.object({ deletionAt: z.iso.datetime() });
export type OrderedDeletion = z.infer<typeof orderedDeletionSchema>;

const teamNameSchema = z.object({ id: idSchema, name: z.string() });

/** What needs a new owner before an account disappears. Names of personal boards stay secret. */
export const belongingsSchema = z.object({
  /** Teams with no other owner, and the members who could take them over. */
  teams: z.array(z.object({ team: teamNameSchema, people: z.array(personRefSchema) })),
  personalBoards: z.int(),
  /** Personal boards that others use as well, with everybody who could take them over. */
  sharedBoards: z.array(
    z.object({
      board: idSchema,
      people: z.array(personRefSchema),
      /** Year and month, because nothing more precise is known. */
      lastUsedMonth: z.string().nullable(),
    }),
  ),
  /** Personal boards that others lose, also if only guests use them, who cannot take them over. */
  boardsUsedByOthers: z.int().min(0),
  /** Valid links the person has created on boards of others. They outlast the account. */
  linksOnOtherBoards: z.int().min(0),
});
export type Belongings = z.infer<typeof belongingsSchema>;

export const handoverSchema = z.union([
  z.strictObject({ board: idSchema, to: idSchema }),
  z.strictObject({ team: idSchema, to: idSchema }),
]);
export type Handover = z.infer<typeof handoverSchema>;

// Quotas

const usageSchema = z.object({ used: z.number(), limit: z.number() });
export type Usage = z.infer<typeof usageSchema>;

export const boardUsageSchema = z.object({
  objects: usageSchema,
  megabytes: usageSchema,
  /** Only a level, because the sum of all boards is nobody's business but the administration's. */
  organization: z.enum(['free', 'nearly_full', 'full']),
});
export type BoardUsage = z.infer<typeof boardUsageSchema>;

export const organizationUsageSchema = z.object({ megabytes: usageSchema });
export type OrganizationUsage = z.infer<typeof organizationUsageSchema>;

/** From this share on, the interface warns. */
export const nearlyFull = 0.8;

export function fillLevel({ used, limit }: Usage): BoardUsage['organization'] {
  if (used >= limit) return 'full';
  return used >= limit * nearlyFull ? 'nearly_full' : 'free';
}

// Audit log

export const auditActions = [
  'sign_in',
  'sign_in_failed',
  'account.blocked',
  'account.unblocked',
  'account.role_changed',
  'account.deletion_ordered',
  'account.deletion_cancelled',
  'account.deleted',
  'account.data_exported',
  'team.created',
  'team.deleted',
  'team.member_changed',
  'project.access_changed',
  'board.access_changed',
  'board.default_changed',
  'board.place_changed',
  'board.owner_changed',
  'board.erased',
  'board.objects_erased',
  'board.opened_with_reason',
  'link.created',
  'link.revoked',
  'link.replaced',
  'invitation.created',
  'organization.changed',
  'audit_log.read',
] as const;
export const auditActionSchema = z.enum(auditActions);
export type AuditAction = z.infer<typeof auditActionSchema>;

/** Tabs of an older version would refuse these, so they get one of the others in their place. */
const laterAuditActions = [
  'project.deleted',
  'board.version_deleted',
  'board.guest_removed',
  'board.export_changed',
  'template.deleted',
  'team.rights_removed',
] as const;
const laterAuditActionSchema = z.enum(laterAuditActions);
export type LaterAuditAction = z.infer<typeof laterAuditActionSchema>;

/** Unknown to tabs of version 0.1.2, which would refuse a page of the log that names them there. */
const newestAuditActions = ['account.created', 'link.changed'] as const;
const newestAuditActionSchema = z.enum(newestAuditActions);

/** What tabs of version 0.1.2 know. */
export const recordedActionSchema = z.enum([...auditActions, ...laterAuditActions]);

/** Everything the log can contain. */
export const loggedActionSchema = z.enum([...recordedActionSchema.options, ...newestAuditActions]);
export type RecordedAction = z.infer<typeof loggedActionSchema>;

/** `null` stands for a value that is not recorded, because it is a free text. */
const settingValueSchema = z.object({
  setting: z.enum(firstSettingNames),
  value: z.union([z.number(), z.boolean(), linkRightSchema, languageSchema]).nullable(),
});

/** What a person has at a team, project or board. `null` stands for nothing. */
const personValueSchema = z.object({
  person: idSchema,
  value: z.union([rightSchema, roleSchema]).nullable(),
});

/** Codes, ids and numbers only. Without free text, names and contents cannot get in. */
export const auditValueSchema = z.union([
  rightSchema,
  roleSchema,
  z.number(),
  z.boolean(),
  accessReasonSchema,
  settingValueSchema,
  personValueSchema,
]);
export type AuditValue = z.infer<typeof auditValueSchema>;

/** The person is `null` if the account no longer exists. */
const auditedPersonSchema = personRefSchema.nullable();

/** An owner, a place or something that is gone. A board without a team is at the account of its owner. */
const auditReferenceSchema = z.object({
  type: z.enum(['account', 'team', 'project', 'version', 'guest', 'template']),
  id: idSchema,
});
export type AuditReference = z.infer<typeof auditReferenceSchema>;

/** What an entry at a board or project has given somebody. */
const endedRightSchema = z.object({
  type: z.enum(['board', 'project']),
  id: idSchema,
  right: rightSchema,
});
export type EndedRight = z.infer<typeof endedRightSchema>;

/** Until when a link is valid. From `viewOnlyFrom` on it only allows viewing. */
const linkEndsSchema = z.object({
  expiresAt: z.iso.datetime(),
  viewOnlyFrom: z.iso.datetime().nullable(),
});

/** What an id stands for now. It is looked up for each reader and never part of the log. */
const auditedNameSchema = z.object({
  /** For a link, that of its board. `null` for a personal board the reader has no access to. */
  name: z.string().nullable(),
  isPersonalBoard: z.boolean(),
  /** What a team looks like now. */
  team: teamSchema.omit({ role: true }).exactOptional(),
});
export type AuditedName = z.infer<typeof auditedNameSchema>;

/** Missing for accounts, which are persons, and for what is gone. */
const named = { named: auditedNameSchema.exactOptional() };

const shownReferenceSchema = auditReferenceSchema.extend({ person: auditedPersonSchema, ...named });

export const auditEventSchema = z.object({
  id: idSchema,
  at: z.iso.datetime(),
  /** `null` if nobody was signed in. */
  actor: z.object({ id: idSchema, person: auditedPersonSchema }).nullable(),
  action: auditActionSchema,
  target: z.object({
    type: z.enum(['account', 'team', 'project', 'board', 'link', 'organization', 'audit_log']),
    id: idSchema.nullable(),
    /** Only for accounts. */
    person: auditedPersonSchema,
    ...named,
  }),
  /** Whose role or right was changed. */
  about: z.object({ id: idSchema, person: auditedPersonSchema }).nullable(),
  before: auditValueSchema.nullable(),
  after: auditValueSchema.nullable(),
  /** What has really happened, where `action` is only the closest one that older tabs know. */
  exactAction: laterAuditActionSchema.exactOptional(),
  /** The same for actions that came later still. Any text is allowed, so that no tab refuses it. */
  newAction: z.string().exactOptional(),
  /** Owner or place before, or what is gone. */
  from: shownReferenceSchema.exactOptional(),
  /** Owner or place afterwards. */
  to: shownReferenceSchema.exactOptional(),
  /** What has ended together for one person. */
  ended: z.array(endedRightSchema.extend(named)).exactOptional(),
  /** What a link was valid until, and what it is valid until now. */
  linkEnds: z.object({ before: linkEndsSchema, after: linkEndsSchema }).exactOptional(),
  /** A setting that came later. Any name is allowed, so that no tab refuses it. */
  laterSetting: z
    .object({ setting: z.string(), before: z.boolean(), after: z.boolean() })
    .exactOptional(),
});
export type AuditEvent = z.infer<typeof auditEventSchema>;

/** What has happened, as exactly as this version knows it. */
export function actionOf({
  action,
  exactAction,
  newAction,
}: Pick<AuditEvent, 'action' | 'exactAction' | 'newAction'>): RecordedAction {
  return newestAuditActionSchema.safeParse(newAction).data ?? exactAction ?? action;
}

export const auditPageSchema = pageSchema(auditEventSchema);
