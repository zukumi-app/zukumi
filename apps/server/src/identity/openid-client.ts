import * as client from 'openid-client';
import { callbackPath, type OidcClient, type SignInChecks, type Vouched } from './oidc-client.ts';
import { ProviderFailure } from './provider-failure.ts';
import { SharedIssuer } from './shared-issuer.ts';

const longestAnswerSeconds = 10;

/** How the server introduces itself to the provider. */
interface ProviderAccess {
  readonly issuer: URL;
  readonly clientId: string;
  readonly clientSecret: string;
  /** Besides the usual ones. */
  readonly scopes?: readonly string[];
}

/** Speaks to the provider. The library makes and checks everything that has to do with keys. */
export class OpenIdClient implements OidcClient {
  private readonly access: ProviderAccess;
  private readonly origin: URL;
  private discovery: Promise<client.Configuration> | null = null;

  constructor(access: ProviderAccess, origin: URL) {
    this.access = access;
    this.origin = origin;
  }

  async authorizationUrl({ state, nonce, codeVerifier }: SignInChecks): Promise<URL> {
    return client.buildAuthorizationUrl(await this.provider(), {
      redirect_uri: new URL(callbackPath, this.origin).href,
      scope: [...new Set(['openid', 'profile', 'email', ...(this.access.scopes ?? [])])].join(' '),
      state,
      nonce,
      code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
      code_challenge_method: 'S256',
    });
  }

  async redeem(callback: URL, checks: SignInChecks): Promise<Vouched> {
    const tokens = await client.authorizationCodeGrant(await this.provider(), callback, {
      expectedState: checks.state,
      expectedNonce: checks.nonce,
      pkceCodeVerifier: checks.codeVerifier,
      idTokenExpected: true,
    });
    return {
      claims: tokens.claims(),
      refreshToken: tokens.refresh_token ?? null,
      accessToken: tokens.access_token,
    };
  }

  async renew(refreshToken: string): Promise<Vouched | null> {
    // Until then nobody has asked about the person, so the failure cannot be about them.
    const provider = await this.provider().catch((error: unknown) => {
      throw new ProviderFailure(isAway(error) ? 'away' : 'misconfigured', error);
    });
    try {
      const tokens = await client.refreshTokenGrant(provider, refreshToken);
      return {
        claims: tokens.claims(),
        refreshToken: tokens.refresh_token ?? refreshToken,
        accessToken: tokens.access_token,
      };
    } catch (error) {
      if (isRefusal(error)) return null;
      if (isAway(error)) throw new ProviderFailure('away', error);
      if (isAboutServer(error)) throw new ProviderFailure('misconfigured', error);
      throw error;
    }
  }

  async describe(accessToken: string, subject: string): Promise<unknown> {
    try {
      const provider = await this.provider();
      const { issuer, userinfo_endpoint: endpoint } = provider.serverMetadata();
      if (endpoint === undefined) return undefined;
      return { ...(await client.fetchUserInfo(provider, accessToken, subject)), iss: issuer };
    } catch (error) {
      throw isAway(error) ? new ProviderFailure('away', error) : error;
    }
  }

  async endSessionUrl(returnTo: URL): Promise<URL | null> {
    const provider = await this.provider();
    if (provider.serverMetadata().end_session_endpoint === undefined) return null;
    return client.buildEndSessionUrl(provider, { post_logout_redirect_uri: returnTo.href });
  }

  /** Asks once. After a failure the next sign-in asks again. */
  private provider(): Promise<client.Configuration> {
    this.discovery ??= this.discover().catch((error: unknown) => {
      this.discovery = null;
      throw error;
    });
    return this.discovery;
  }

  private async discover(): Promise<client.Configuration> {
    const { issuer, clientId, clientSecret } = this.access;
    const provider = await client.discovery(issuer, clientId, undefined, secretIn(clientSecret), {
      timeout: longestAnswerSeconds,
      // Without it, the library trusts the connection and does not check the signature.
      execute: [client.enableNonRepudiationChecks],
    });
    if (provider.serverMetadata().issuer.includes('{')) throw new SharedIssuer();
    return provider;
  }
}

/** Sends the secret the way the provider wants it. Saying nothing means the usual one. */
function secretIn(secret: string): client.ClientAuth {
  const [inHeader, inBody] = [client.ClientSecretBasic(secret), client.ClientSecretPost(secret)];
  return (server, ...request) => {
    const methods = server.token_endpoint_auth_methods_supported ?? ['client_secret_basic'];
    const isOnlyInBody =
      methods.includes('client_secret_post') && !methods.includes('client_secret_basic');
    (isOnlyInBody ? inBody : inHeader)(server, ...request);
  };
}

/** The session at the provider is over. */
function isRefusal(error: unknown): boolean {
  return error instanceof client.ResponseBodyError && error.error === 'invalid_grant';
}

/** The provider does not accept the name or the secret of the server. */
function isAboutServer(error: unknown): boolean {
  if (error instanceof client.WWWAuthenticateChallengeError) return error.status === 401;
  return (
    error instanceof client.ResponseBodyError &&
    ['invalid_client', 'unauthorized_client'].includes(error.error)
  );
}

/** No connection, no answer in time, too many requests or a failure of the provider itself. */
function isAway(error: unknown): boolean {
  if (error instanceof Response) return isTrouble(error.status);
  if (!(error instanceof Error)) return false;
  // Without a code it comes from the network, with one from the checks of the library.
  if (error instanceof TypeError && !('code' in error)) return true;
  if (error.name === 'TimeoutError') return true;
  if ('code' in error && error.code === 'OAUTH_TIMEOUT') return true;
  if ('status' in error && typeof error.status === 'number') return isTrouble(error.status);
  return isAway(error.cause);
}

function isTrouble(status: number): boolean {
  return status === 429 || status >= 500;
}
