import type { DemoPerson } from '@zukumi/model/service';
import type { PictureSource } from '../account-pictures/download-picture.ts';

/** Verified identity. Issuer and subject alone say who it is. */
export interface ExternalIdentity {
  readonly issuer: string;
  readonly subject: string;
  /** Never empty. The provider may only have given a hint, such as a login. */
  readonly displayName: string;
  /** Creates or renews the account. Missing where accounts are made in advance. */
  readonly profile?: AccountProfile;
  /**
   * Asks where the picture of the person is. Missing if the server wants none. It holds the access token,
   * so nobody may keep it.
   */
  readonly findPicture?: () => Promise<PictureSource | 'none' | 'refused'>;
}

export interface AccountProfile {
  /** Whether the provider has said how the person is called. Otherwise an account keeps its name. */
  readonly isNamed: boolean;
  /** Verified by the provider. Never says who somebody is, because addresses can change hands. */
  readonly email: string | null;
  /** The provider says that the address is not theirs. Otherwise an account keeps the one it has. */
  readonly isEmailRefuted: boolean;
  readonly admission: Admission;
  /** What the groups at the provider say. `null` if they do not decide about roles. */
  readonly role: 'admin' | 'member' | null;
  /** Secret for asking the provider again later. `null` if it gives none. */
  readonly refreshToken: string | null;
}

/**
 * What the group at the provider says. `granted`: the person may sign in, whatever the address is.
 * `refused`: they may not, whatever the address is. `open`: no group decides, so existing accounts go
 * on and an allowed domain is needed for new ones.
 */
export type Admission = 'granted' | 'refused' | 'open';

/**
 * One way to sign in. Accounts, sessions and rights do not know which one was used, so another way only
 * has to turn its proof into an identity.
 */
export interface IdentityProvider {
  /** People to pick from. Empty if they have to prove who they are. */
  readonly persons: readonly DemoPerson[];
  /** `null` if the input proves no identity. */
  identify: (input: unknown) => Promise<ExternalIdentity | null>;
}
