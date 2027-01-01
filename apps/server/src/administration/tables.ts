import type { Id } from '@zukumi/model';
import type { OrganizationSettings } from '@zukumi/model/service';
import type { ColumnType, Generated } from 'kysely';

/** Adds to the tables of the identity what only the administration changes. */
export interface AdministrationTables {
  organization: {
    /** Counts changes of the settings. */
    version: Generated<number>;
    allowed_domains: Generated<string[]>;
    longest_link_days: Generated<number>;
    highest_link_right: Generated<OrganizationSettings['highestLinkRight']>;
    trash_days: Generated<number>;
    deleted_object_days: Generated<number>;
    /** How long the audit log keeps its entries. Only set when the installation is set up. */
    audit_months: Generated<number>;
    automatic_version_days: Generated<number>;
    board_objects: Generated<number>;
    board_megabytes: Generated<number>;
    organization_megabytes: Generated<number>;
    allows_hiding_pointer: Generated<boolean>;
    /** Those that are on. It may hold some that this version no longer knows. */
    plugins: Generated<string[]>;
    /** Who becomes the first owner. Gone as soon as there is one. */
    first_owner_email: ColumnType<string | null, string | null | undefined, string | null>;
  };
  account: {
    email: string | null;
    /** When the provider has last said that the address belongs to the person. */
    email_confirmed_at: Date | null;
    blocked_at: Date | null;
    /** From then on the deletion cannot be taken back. */
    deletion_at: Date | null;
  };
  /** People whose account is deleted. */
  former_person: { id: Id; kind: 'member' | 'guest' };
}
