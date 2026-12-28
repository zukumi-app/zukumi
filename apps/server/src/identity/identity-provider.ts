/** Verified identity. It never contains an e-mail address, because those can change hands. */
export interface ExternalIdentity {
  readonly issuer: string;
  readonly subject: string;
  readonly displayName: string;
}

/** One way to sign in. Accounts, sessions and rights do not know which one was used. */
export interface IdentityProvider {
  /** `null` if the input proves no identity. */
  identify: (input: unknown) => Promise<ExternalIdentity | null>;
}
