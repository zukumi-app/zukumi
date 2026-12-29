import type { PictureConfiguration } from '../config.ts';
import type { ClaimNames } from './claim-names.ts';

/** Ties the answer of the provider to the one browser that has asked for it. */
export interface SignInChecks {
  readonly state: string;
  readonly nonce: string;
  readonly codeVerifier: string;
}

/** What the provider has vouched for. */
export interface Vouched {
  /** Claims of the ID token. `undefined` if a renewal has brought none. */
  readonly claims: unknown;
  /** Secret for asking again later. `null` if the provider gives none. */
  readonly refreshToken: string | null;
  /** Lets the server ask for claims the ID token leaves out. It is kept nowhere. */
  readonly accessToken: string;
}

/** What a library for OpenID Connect does for the server. Nothing here is checked by hand. */
export interface OidcClient {
  /** Where the browser goes to sign in: authorization code with PKCE, state and nonce. */
  readonly authorizationUrl: (checks: SignInChecks) => Promise<URL>;
  /**
   * Exchanges the code in the address the browser has come back to. Returns the claims of the ID token
   * after checking state, nonce, signature, issuer, audience and time, and throws if one is wrong.
   */
  readonly redeem: (callback: URL, checks: SignInChecks) => Promise<Vouched>;
  /**
   * Asks again. `null` if the provider refuses. Throws a failure of the provider if that says nothing
   * about the person, and any other error if the answer cannot be trusted.
   */
  readonly renew: (refreshToken: string) => Promise<Vouched | null>;
  /**
   * Claims about this person from the provider itself. `undefined` if it does not offer them. Throws a
   * failure of the provider if it does not answer.
   */
  readonly describe: (accessToken: string, subject: string) => Promise<unknown>;
  /** Where the browser goes to sign out there as well. `null` if the provider does not offer it. */
  readonly endSessionUrl: (returnTo: URL) => Promise<URL | null>;
}

export interface OidcSettings {
  readonly client: OidcClient;
  /** Whoever is in this group of the provider may sign in. `null` if no group decides. */
  readonly admittedGroup: string | null;
  /** Whoever is in this group administers and may sign in. `null` if roles are given here alone. */
  readonly adminGroup: string | null;
  readonly claims: ClaimNames;
  /** Where pictures of people come from. `null` if the operator wants none. */
  readonly picture: PictureConfiguration | null;
}

/** Where the provider sends the browser back to. It has to be registered there. */
export const callbackPath = '/auth/oidc/callback';
