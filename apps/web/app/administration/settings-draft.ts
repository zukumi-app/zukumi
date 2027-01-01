import type { Language } from '@zukumi/model';
import {
  linkDaysSchema,
  organizationChangeSchema,
  organizationSettingsSchema,
  settingNames,
  type LinkRight,
  type Organization,
  type OrganizationPatch,
  type OrganizationSettings,
  type SettingName,
} from '@zukumi/model/service';

const { retention, quotas } = organizationSettingsSchema.shape;
const numbers = {
  longestLinkDays: linkDaysSchema,
  'retention.trashDays': retention.shape.trashDays,
  'retention.deletedObjectDays': retention.shape.deletedObjectDays,
  'retention.automaticVersionDays': retention.shape.automaticVersionDays,
  'quotas.boardObjects': quotas.shape.boardObjects,
  'quotas.boardMegabytes': quotas.shape.boardMegabytes,
  'quotas.organizationMegabytes': quotas.shape.organizationMegabytes,
} as const;
export type NumberSetting = keyof typeof numbers;

/** What stands in the fields. Numbers stay text until saved, so that a field can be empty. */
export type SettingsDraft = {
  name: string;
  defaultLanguage: Language;
  /** One domain per line. */
  allowedDomains: string;
  allowsGuests: boolean;
  allowsHidingPointer: boolean;
  highestLinkRight: LinkRight;
} & Record<NumberSetting, string>;

export function boundsOf(setting: NumberSetting): { min: number; max: number } {
  const { minValue, maxValue } = numbers[setting];
  return { min: minValue ?? 0, max: maxValue ?? Number.MAX_SAFE_INTEGER };
}

export function draftOf(settings: OrganizationSettings): SettingsDraft {
  return {
    name: settings.name,
    defaultLanguage: settings.defaultLanguage,
    allowedDomains: settings.allowedDomains.join('\n'),
    allowsGuests: settings.allowsGuests,
    allowsHidingPointer: settings.allowsHidingPointer,
    highestLinkRight: settings.highestLinkRight,
    longestLinkDays: String(settings.longestLinkDays),
    'retention.trashDays': String(settings.retention.trashDays),
    'retention.deletedObjectDays': String(settings.retention.deletedObjectDays),
    'retention.automaticVersionDays': String(settings.retention.automaticVersionDays),
    'quotas.boardObjects': String(settings.quotas.boardObjects),
    'quotas.boardMegabytes': String(settings.quotas.boardMegabytes),
    'quotas.organizationMegabytes': String(settings.quotas.organizationMegabytes),
  };
}

export function changedSettings(base: Organization, draft: SettingsDraft): SettingName[] {
  return differing(draftOf(base), draft);
}

function differing(before: SettingsDraft, draft: SettingsDraft): SettingName[] {
  return settingNames.filter((setting) => draft[setting] !== before[setting]);
}

export type DraftResult =
  | { readonly type: 'patch'; readonly patch: OrganizationPatch }
  | { readonly type: 'invalid'; readonly settings: readonly SettingName[] };

/** Only what has changed, so that two people can change different settings. */
export function readDraft(base: Organization, draft: SettingsDraft): DraftResult {
  const patch: Record<string, unknown> = {};
  for (const setting of changedSettings(base, draft)) {
    const value = valueOf(setting, draft);
    const [group = '', key] = setting.split('.');
    patch[group] = key === undefined ? value : { ...(patch[group] ?? {}), [key]: value };
  }
  const result = organizationChangeSchema.safeParse(patch);
  if (result.success) return { type: 'patch', patch: result.data };
  const paths = result.error.issues.map(({ path }) => path.join('.'));
  return {
    type: 'invalid',
    settings: settingNames.filter((setting) =>
      paths.some((path) => path === setting || path.startsWith(`${setting}.`)),
    ),
  };
}

/** Keeps what the person has entered and takes over everything else that others have changed. */
export function carryOver(
  base: Organization,
  draft: SettingsDraft,
  latest: Organization,
): SettingsDraft {
  return enteredSince(draftOf(base), draft, latest);
}

/** What has been saved, with everything the person has entered since it was sent. */
export function enteredSince(
  sent: SettingsDraft,
  draft: SettingsDraft,
  saved: Organization,
): SettingsDraft {
  const carried = draftOf(saved);
  for (const setting of differing(sent, draft)) keep(setting, draft, carried);
  return carried;
}

function keep<Setting extends SettingName>(
  setting: Setting,
  from: Pick<SettingsDraft, Setting>,
  to: Pick<SettingsDraft, Setting>,
): void {
  to[setting] = from[setting];
}

function valueOf(setting: SettingName, draft: SettingsDraft): unknown {
  if (setting === 'allowedDomains') return domainsIn(draft.allowedDomains);
  if (!(setting in numbers)) return draft[setting];
  const entered = String(draft[setting]).trim();
  return /^\d+$/.test(entered) ? Number(entered) : null;
}

function domainsIn(text: string): string[] {
  const domains = text.split(/[\s,;]+/).map((domain) => domain.toLowerCase());
  return [...new Set(domains.filter((domain) => domain !== ''))];
}
