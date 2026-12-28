import type { Id, Language, PersonColor, Role } from '@zukumi/model';
import type { StoredPreferences } from '@zukumi/model/service';
import type { ColumnType, Generated } from 'kysely';

export interface IdentityTables {
  organization: {
    id: Id;
    name: string;
    default_language: Language;
    /** Whether people without an account may join boards through a link. */
    allows_guests: Generated<boolean>;
  };
  account: {
    id: Id;
    organization_id: Id;
    /** Together with the subject the identity of the person, whatever way they sign in. */
    issuer: string;
    subject: string;
    display_name: string;
    color: PersonColor;
    role: Role;
    created_at: Date;
  };
  session: {
    /** SHA-256 of the cookie. The cookie itself is not stored. */
    token_hash: Buffer;
    /** A session belongs to either an account or a guest. */
    account_id: ColumnType<Id | null, Id | undefined, never>;
    guest_id: ColumnType<Id | null, Id | undefined, never>;
    created_at: Date;
    expires_at: Date;
  };
  preference: {
    account_id: Id;
    /** Only what the person has chosen. Defaults apply to everything else. */
    data: ColumnType<StoredPreferences, string, string>;
    /** Choices that only the person may know, encrypted. `null` until the first change. */
    sealed: ColumnType<Buffer | null, Buffer | undefined, Buffer>;
    updated_at: Date;
  };
}
