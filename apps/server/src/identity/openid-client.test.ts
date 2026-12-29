import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Issuer, type Fault } from '../../test/support/issuer.ts';
import { OpenIdClient } from './openid-client.ts';
import { ProviderFailure } from './provider-failure.ts';
import { SharedIssuer } from './shared-issuer.ts';

const origin = new URL('https://board.example.org');
const checks = {
  state: randomUUID(),
  nonce: randomUUID(),
  codeVerifier: `${randomUUID()}${randomUUID()}`,
};
const longAgo = Math.floor(Date.now() / 1000) - 3600;

let issuer: Issuer;
let client: OpenIdClient;

function clientOf(
  { url, clientId, clientSecret }: Issuer,
  scopes: readonly string[] = [],
): OpenIdClient {
  return new OpenIdClient({ issuer: url, clientId, clientSecret, scopes }, origin);
}

beforeEach(() => {
  issuer = new Issuer();
  vi.stubGlobal('fetch', issuer.fetch);
  client = clientOf(issuer);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('ZUG-01: with a right answer should return who has signed in', async () => {
  const back = issuer.signIn(await client.authorizationUrl(checks));

  const { claims } = await client.redeem(back, checks);

  expect(claims).toMatchObject({ iss: issuer.url.href, sub: issuer.subject });
});

it('ZUG-01: with further scopes should ask for each of them once', async () => {
  const url = await clientOf(issuer, ['offline_access', 'email']).authorizationUrl(checks);

  expect(url.searchParams.get('scope')).toBe('openid profile email offline_access');
});

it('ZUG-01 AK3: with a sign-in begun should send state, nonce and only the hash of the verifier', async () => {
  const url = await client.authorizationUrl(checks);

  const { code_challenge: challenge, ...asked } = Object.fromEntries(url.searchParams);
  expect(asked).toEqual({
    client_id: issuer.clientId,
    response_type: 'code',
    redirect_uri: 'https://board.example.org/auth/oidc/callback',
    scope: 'openid profile email',
    state: checks.state,
    nonce: checks.nonce,
    code_challenge_method: 'S256',
  });
  expect(challenge).toMatch(/^[\w-]{43}$/);
  expect(url.href).not.toContain(checks.codeVerifier);
});

const claimRefused = 'OAUTH_JWT_CLAIM_COMPARISON_FAILED';
const answerRefused = 'OAUTH_INVALID_RESPONSE';

const faults: [string, Fault, string][] = [
  ['another nonce', { claims: { nonce: 'other' } }, claimRefused],
  ['no nonce', { claims: { nonce: undefined } }, answerRefused],
  [
    'an ID token that has expired',
    { claims: { exp: longAgo } },
    'OAUTH_JWT_TIMESTAMP_CHECK_FAILED',
  ],
  ['an ID token for somebody else', { claims: { aud: 'other' } }, claimRefused],
  [
    'an ID token for several, made out to another',
    { claims: { aud: ['zukumi', 'other'], azp: 'other' } },
    claimRefused,
  ],
  ['an ID token of another issuer', { claims: { iss: 'https://id.example.com' } }, claimRefused],
  ['a signature with an unknown key', { signature: 'foreign' }, answerRefused],
  ['a signature with the secret of the client', { signature: 'secret' }, answerRefused],
  ['no signature', { signature: 'none' }, answerRefused],
  ['no ID token', { withoutIdToken: true }, answerRefused],
  ['another state', { answer: { state: 'other' } }, answerRefused],
  ['the name of another issuer', { answer: { iss: 'https://id.example.com' } }, answerRefused],
];

it.each(faults)('ZUG-01 AK2: with %s should refuse the answer', async (_case, fault, code) => {
  const back = issuer.signIn(await client.authorizationUrl(checks), fault);

  await expect(client.redeem(back, checks)).rejects.toMatchObject({ code });
});

it('ZUG-01 AK3: with an answer used before should refuse it', async () => {
  const back = issuer.signIn(await client.authorizationUrl(checks));
  await client.redeem(back, checks);

  await expect(client.redeem(back, checks)).rejects.toMatchObject({ error: 'invalid_grant' });
});

it.each([
  ['another verifier', randomUUID().repeat(2)],
  ['no verifier', ''],
])('ZUG-01 AK3: with %s should get nothing for the code', async (_case, codeVerifier) => {
  const back = issuer.signIn(await client.authorizationUrl(checks));

  const answer = client.redeem(back, { ...checks, codeVerifier });

  await expect(answer).rejects.toMatchObject({ error: 'invalid_grant' });
});

it('ZUG-01: with a provider that was away should ask it again', async () => {
  issuer.isAway = true;
  await expect(client.authorizationUrl(checks)).rejects.toThrow();
  issuer.isAway = false;

  expect((await client.authorizationUrl(checks)).origin).toBe(issuer.url.origin);
});

it('ZUG-01 AK2: with a provider that calls itself something else should not send anybody there', async () => {
  issuer.metadata = { issuer: 'https://id.example.com' };

  await expect(client.authorizationUrl(checks)).rejects.toMatchObject({
    code: 'OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED',
  });
});

it('ZUG-03: with signing out at the provider should name this application and the way back', async () => {
  const url = await client.endSessionUrl(new URL('/sign-in', origin));

  expect(url?.pathname).toBe('/logout');
  expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
    client_id: issuer.clientId,
    post_logout_redirect_uri: 'https://board.example.org/sign-in',
  });
});

it('ZUG-03: with a provider that cannot sign out should say so', async () => {
  issuer.metadata = { end_session_endpoint: undefined };

  expect(await client.endSessionUrl(new URL('/sign-in', origin))).toBeNull();
});

/** The secret for asking again, right after somebody has signed in. */
async function refreshTokenOf(): Promise<string> {
  const back = issuer.signIn(await client.authorizationUrl(checks));
  const { refreshToken } = await client.redeem(back, checks);
  return refreshToken ?? '';
}

it('VWC-08 AK2: with somebody still signed in there should confirm them and bring a new secret', async () => {
  const refreshToken = await refreshTokenOf();

  const vouched = await client.renew(refreshToken);

  expect(vouched?.claims).toMatchObject({ sub: issuer.subject });
  expect(vouched?.refreshToken).not.toBe(refreshToken);
});

it('VWC-08 AK2: with the session ended there should say that the provider refuses', async () => {
  const refreshToken = await refreshTokenOf();
  issuer.endSessions();

  expect(await client.renew(refreshToken)).toBeNull();
});

it('VWC-08 AK2: with a provider that does not answer should not take it for a refusal', async () => {
  const refreshToken = await refreshTokenOf();
  issuer.isAway = true;

  await expect(client.renew(refreshToken)).rejects.toMatchObject({ reason: 'away' });
});

it.each([429, 500, 503])(
  'VWC-08 AK2: with the status %i from the provider should count it as away',
  async (status) => {
    const refreshToken = await refreshTokenOf();
    issuer.trouble = status;

    await expect(client.renew(refreshToken)).rejects.toMatchObject({ reason: 'away' });
  },
);

it.each([429, 500, 503])(
  'VWC-08 AK2: with the status %i when asked about the person should count the provider as away',
  async (status) => {
    issuer.personTrouble = status;

    await expect(client.describe('access', issuer.subject)).rejects.toMatchObject({
      reason: 'away',
    });
  },
);

it('VWC-08 AK2: with a refusal when asked about the person should not count the provider as away', async () => {
  issuer.personTrouble = 403;

  const error: unknown = await client
    .describe('access', issuer.subject)
    .catch((reason: unknown) => reason);

  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(ProviderFailure);
});

it.each([
  ['only in the body', ['client_secret_post', 'private_key_jwt']],
  ['in the header as well', ['client_secret_post', 'client_secret_basic']],
])('ZUG-01: with a provider that takes the secret %s should sign in', async (_case, methods) => {
  issuer.metadata = { token_endpoint_auth_methods_supported: methods };
  const back = issuer.signIn(await client.authorizationUrl(checks));

  expect((await client.redeem(back, checks)).claims).toMatchObject({ sub: issuer.subject });
});

it('ZUG-01 AK5: with an address that stands for many organizations should trust none of them', async () => {
  const url = new URL('https://login.microsoftonline.com/common/v2.0');
  const metadata = {
    issuer: 'https://login.microsoftonline.com/{tenantid}/v2.0',
    authorization_endpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  };
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json(metadata)));
  const shared = new OpenIdClient(
    { issuer: url, clientId: 'zukumi', clientSecret: 'secret' },
    origin,
  );

  await expect(shared.authorizationUrl(checks)).rejects.toThrow(SharedIssuer);
});

it('VWC-08 AK2: with a server that has never reached the provider should count it as away', async () => {
  issuer.isAway = true;

  await expect(client.renew('secret')).rejects.toMatchObject({ reason: 'away' });
});

const untrusted: [string, Fault][] = [
  ['a signature with an unknown key', { signature: 'foreign' }],
  ['an ID token of another issuer', { claims: { iss: 'https://id.example.com' } }],
  ['an ID token for somebody else', { claims: { aud: 'other' } }],
];

it.each(untrusted)(
  'VWC-08 AK2: with %s in a renewal should not count the provider as away',
  async (_case, fault) => {
    const refreshToken = await refreshTokenOf();
    issuer.renewalFault = fault;

    const error: unknown = await client.renew(refreshToken).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ProviderFailure);
  },
);

it('VWC-08 AK2: with a refusal for another reason should not count the provider as away', async () => {
  const refreshToken = await refreshTokenOf();
  issuer.refusal = 'invalid_scope';

  await expect(client.renew(refreshToken)).rejects.not.toBeInstanceOf(ProviderFailure);
});

it('VWC-08 AK2: with a server that may not renew should say that it is set up wrongly', async () => {
  const refreshToken = await refreshTokenOf();
  issuer.refusal = 'unauthorized_client';

  await expect(client.renew(refreshToken)).rejects.toMatchObject({ reason: 'misconfigured' });
});

it('VWC-08 AK2: with no ID token in a renewal should get the groups from the provider itself', async () => {
  const refreshToken = await refreshTokenOf();
  issuer.renewalFault = { withoutIdToken: true };
  issuer.groups = ['boards'];

  const renewed = await client.renew(refreshToken);
  const claims = await client.describe(renewed?.accessToken ?? '', issuer.subject);

  expect(renewed?.claims).toBeUndefined();
  expect(claims).toEqual({ iss: issuer.url.href, sub: issuer.subject, groups: ['boards'] });
});

it('VWC-08 AK2: with the provider describing somebody else should refuse it', async () => {
  await expect(client.describe('access', 'somebody-else')).rejects.toThrow();
});

it('VWC-08 AK2: with a provider that describes nobody should say so', async () => {
  issuer.metadata = { userinfo_endpoint: undefined };

  expect(await client.describe('access', issuer.subject)).toBeUndefined();
});

it('VWC-08 AK2: with the secret of the client no longer valid should not take it for a refusal', async () => {
  const refreshToken = await refreshTokenOf();
  const mistaken = new OpenIdClient(
    { issuer: issuer.url, clientId: issuer.clientId, clientSecret: randomUUID() },
    origin,
  );

  await expect(mistaken.renew(refreshToken)).rejects.toMatchObject({ reason: 'misconfigured' });
});
