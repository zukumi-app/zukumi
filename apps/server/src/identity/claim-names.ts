/** Under which names the provider tells what the server has to know about a person. */
export interface ClaimNames {
  /** A list of groups or roles. */
  readonly groups: string;
  readonly name: string;
  readonly email: string;
  /** Tells whether the address has been verified. */
  readonly emailVerified: string;
}

/** As OpenID Connect names them. For groups it has no name, but most providers use this one. */
export const usualClaims: ClaimNames = {
  groups: 'groups',
  name: 'name',
  email: 'email',
  emailVerified: 'email_verified',
};
