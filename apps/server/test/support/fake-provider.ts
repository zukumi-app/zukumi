import type { OidcClient, Vouched } from '../../src/identity/oidc-client.ts';
import { ProviderFailure } from '../../src/identity/provider-failure.ts';

export const providerIssuer = 'https://id.example.org';

export interface Claims {
  readonly sub: string;
  readonly name?: string | undefined;
  readonly preferred_username?: string;
  readonly email?: string | undefined;
  readonly email_verified?: boolean | undefined;
  readonly groups?: readonly string[];
  readonly picture?: string;
}

export function claimsOf(sub: string, name: string): Claims {
  return { sub, name, email: `${sub}@example.org`, email_verified: true };
}

/** Stands for the library: hands out the claims only if the answer fits the question. */
export class FakeProvider implements OidcClient {
  claims: Claims = claimsOf('mira', 'Mira Sandhoff');
  isBroken = false;
  /** The person has been blocked there, or their session has ended. */
  isRefusing = false;
  /** It does not accept the secret of the server. */
  isMisconfigured = false;
  /** Renewals come without an ID token, as some providers do it. */
  leavesOutClaims = false;
  /** Only the address that tells more about people does not answer. */
  isSilentAboutPeople = false;
  givesRefreshTokens = true;
  /** Secrets it was asked with, in this order. */
  readonly renewals: string[] = [];

  authorizationUrl({ state }: { state: string }): Promise<URL> {
    if (this.isBroken) return Promise.reject(new Error('offline'));
    return Promise.resolve(new URL(`${providerIssuer}/authorize?state=${state}`));
  }

  redeem(callback: URL, { state }: { state: string }): Promise<Vouched> {
    if (this.isBroken || callback.searchParams.get('state') !== state) {
      return Promise.reject(new Error('the answer does not fit'));
    }
    return Promise.resolve(this.vouch());
  }

  renew(refreshToken: string): Promise<Vouched | null> {
    this.renewals.push(refreshToken);
    if (this.isBroken) return Promise.reject(new ProviderFailure('away'));
    if (this.isMisconfigured) return Promise.reject(new ProviderFailure('misconfigured'));
    if (this.isRefusing) return Promise.resolve(null);
    const { claims, ...vouched } = this.vouch();
    return Promise.resolve({
      ...vouched,
      claims: this.leavesOutClaims ? undefined : claims,
    });
  }

  describe(): Promise<unknown> {
    if (this.isSilentAboutPeople) return Promise.reject(new ProviderFailure('away'));
    return Promise.resolve(this.vouch().claims);
  }

  endSessionUrl(returnTo: URL): Promise<URL | null> {
    const query = new URLSearchParams({ to: returnTo.href });
    return Promise.resolve(new URL(`${providerIssuer}/logout?${query.toString()}`));
  }

  private vouch(): Vouched {
    const refreshToken = `secret ${String(this.renewals.length)}`;
    return {
      claims: { iss: providerIssuer, ...this.claims },
      refreshToken: this.givesRefreshTokens ? refreshToken : null,
      accessToken: 'access',
    };
  }
}
