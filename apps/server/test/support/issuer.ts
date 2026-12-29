import { createHash, createHmac, generateKeyPairSync, randomUUID, sign } from 'node:crypto';

const keyId = 'key';
const lifetimeSeconds = 300;

/** What an issuer that is mistaken or malicious does differently. */
export interface Fault {
  /** Replaces claims of the ID token. `undefined` leaves one out. */
  readonly claims?: Readonly<Record<string, unknown>>;
  /** `foreign` signs with a key the issuer does not publish, `secret` with the secret of the client. */
  readonly signature?: 'foreign' | 'secret' | 'none';
  /** Replaces parameters of the address the browser comes back to. */
  readonly answer?: Readonly<Record<string, string>>;
  readonly withoutIdToken?: boolean;
}

interface Grant {
  readonly challenge: string;
  readonly nonce: string;
  readonly redirectUri: string;
  readonly fault: Fault;
}

type Json = Readonly<Record<string, unknown>>;

const newKeyPair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });

/** A provider for OpenID Connect without a network. All its keys and secrets are made anew. */
export class Issuer {
  readonly url = new URL('https://id.example.org/');
  readonly clientId = 'zukumi';
  readonly clientSecret = randomUUID();
  readonly subject = randomUUID();
  /** Replaces what the issuer tells about itself. */
  metadata: Json = {};
  isAway = false;
  /** Answers questions for tokens with this status and nothing else. */
  trouble: number | null = null;
  /** The same for questions about the person. */
  personTrouble: number | null = null;
  /** Answers renewals with this error. */
  refusal: string | null = null;
  /** What the next renewal does differently. */
  renewalFault: Fault = {};
  /** What it says about the person apart from the ID token. */
  groups: readonly string[] = [];
  private readonly keys = newKeyPair();
  private readonly foreignKeys = newKeyPair();
  private readonly grants = new Map<string, Grant>();
  /** Everybody who is signed in, by the secret that renews it. Each works once. */
  private readonly signedIn = new Map<string, Grant>();

  /** Stands for the network between the server and the issuer. */
  readonly fetch = async (...request: Parameters<typeof fetch>): Promise<Response> => {
    if (this.isAway) throw new TypeError('fetch failed');
    const [status, body] = await this.answerTo(new Request(...request));
    return Response.json(body, { status });
  };

  /** Somebody signs in at the given address. Returns where the browser is sent back to. */
  signIn(authorization: URL, fault: Fault = {}): URL {
    const asked = authorization.searchParams;
    const challenge = asked.get('code_challenge');
    if (challenge === null || asked.get('code_challenge_method') !== 'S256') {
      throw new Error('PKCE is missing');
    }
    const redirectUri = asked.get('redirect_uri') ?? '';
    const code = randomUUID();
    this.grants.set(code, { challenge, nonce: asked.get('nonce') ?? '', redirectUri, fault });
    const back = new URL(redirectUri);
    back.search = new URLSearchParams({
      code,
      state: asked.get('state') ?? '',
      iss: this.url.href,
      ...fault.answer,
    }).toString();
    return back;
  }

  /** The administration of the issuer ends all sessions, or blocks the person. */
  endSessions(): void {
    this.signedIn.clear();
  }

  private async answerTo(request: Request): Promise<[status: number, body: Json]> {
    switch (new URL(request.url).pathname) {
      case '/.well-known/openid-configuration':
        return [200, this.describe()];
      case '/keys':
        return [200, { keys: [this.publicKey()] }];
      case '/token':
        return this.trouble === null ? this.answerForTokens(request) : [this.trouble, {}];
      case '/person':
        return this.personTrouble === null
          ? [200, { sub: this.subject, groups: this.groups }]
          : [this.personTrouble, {}];
      default:
        return [404, {}];
    }
  }

  private describe(): Json {
    const at = (path: string): string => new URL(path, this.url).href;
    return {
      issuer: this.url.href,
      authorization_endpoint: at('authorize'),
      token_endpoint: at('token'),
      jwks_uri: at('keys'),
      userinfo_endpoint: at('person'),
      end_session_endpoint: at('logout'),
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      code_challenge_methods_supported: ['S256'],
      authorization_response_iss_parameter_supported: true,
      ...this.metadata,
    };
  }

  private publicKey(): Json {
    const key = this.keys.publicKey.export({ format: 'jwk' });
    return { ...key, kid: keyId, alg: 'RS256', use: 'sig' };
  }

  private async answerForTokens(request: Request): Promise<[status: number, body: Json]> {
    const form = new URLSearchParams(await request.text());
    if (!this.isClient(request.headers.get('authorization'), form)) {
      return [401, { error: 'invalid_client' }];
    }
    const isRenewal = form.get('grant_type') === 'refresh_token';
    if (isRenewal && this.refusal !== null) return [400, { error: this.refusal }];
    const grant = isRenewal ? this.renew(form) : this.redeem(form);
    return grant === undefined ? [400, { error: 'invalid_grant' }] : [200, this.tokensFor(grant)];
  }

  /** Every code works once, and only for whoever has asked for it. */
  private redeem(form: URLSearchParams): Grant | undefined {
    const code = form.get('code') ?? '';
    const grant = this.grants.get(code);
    this.grants.delete(code);
    const verifier = form.get('code_verifier') ?? '';
    const isRightful =
      grant?.challenge === createHash('sha256').update(verifier).digest('base64url') &&
      grant.redirectUri === form.get('redirect_uri');
    return isRightful ? grant : undefined;
  }

  private renew(form: URLSearchParams): Grant | undefined {
    const token = form.get('refresh_token') ?? '';
    const grant = this.signedIn.get(token);
    this.signedIn.delete(token);
    return grant === undefined ? undefined : { ...grant, fault: this.renewalFault };
  }

  private tokensFor(grant: Grant): Json {
    const refreshToken = randomUUID();
    this.signedIn.set(refreshToken, grant);
    return {
      access_token: randomUUID(),
      token_type: 'Bearer',
      refresh_token: refreshToken,
      ...(grant.fault.withoutIdToken !== true && { id_token: this.idToken(grant) }),
    };
  }

  /**
   * In the header, name and secret are encoded like a form before they are joined, see RFC 6749, 2.3.1.
   * An issuer that does not name the header takes only the body.
   */
  private isClient(authorization: string | null, form: URLSearchParams): boolean {
    const { token_endpoint_auth_methods_supported: methods = ['client_secret_basic'] } =
      this.metadata;
    if (!Array.isArray(methods) || !methods.includes('client_secret_basic')) {
      return (
        authorization === null &&
        form.get('client_id') === this.clientId &&
        form.get('client_secret') === this.clientSecret
      );
    }
    if (authorization === null) return false;
    const given = Buffer.from(authorization.replace('Basic ', ''), 'base64').toString();
    return decodeURIComponent(given) === `${this.clientId}:${this.clientSecret}`;
  }

  private idToken({ nonce, fault: { claims, signature } }: Grant): string {
    const now = Math.floor(Date.now() / 1000);
    const alg = { foreign: 'RS256', secret: 'HS256', none: 'none' }[signature ?? 'foreign'];
    const content = [
      { alg, kid: keyId },
      {
        iss: this.url.href,
        sub: this.subject,
        aud: this.clientId,
        iat: now,
        exp: now + lifetimeSeconds,
        nonce,
        ...claims,
      },
    ]
      .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
      .join('.');
    return `${content}.${this.signatureOf(content, signature)}`;
  }

  private signatureOf(content: string, signature: Fault['signature']): string {
    if (signature === 'none') return '';
    if (signature === 'secret') {
      return createHmac('sha256', this.clientSecret).update(content).digest('base64url');
    }
    const { privateKey } = signature === 'foreign' ? this.foreignKeys : this.keys;
    return sign('sha256', Buffer.from(content), privateKey).toString('base64url');
  }
}
