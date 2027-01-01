import { Logger } from '@nestjs/common';
import { afterEach, expect, it, vi } from 'vitest';
import type { PictureConfiguration } from '../config.ts';
import { usualClaims, type ClaimNames } from './claim-names.ts';
import type { AccountProfile, Admission } from './identity-provider.ts';
import type { OidcClient } from './oidc-client.ts';
import { OidcIdentityProvider } from './oidc-identity.provider.ts';
import { ProviderAnswer } from './provider-answer.ts';
import { ProviderFailure } from './provider-failure.ts';
import { GroupsLeftOut } from './read-claims.ts';

const checks = { state: 'state', nonce: 'nonce', codeVerifier: 'verifier' };
const answer = new ProviderAnswer(new URL('https://board.example.org/auth/oidc/callback'), checks);
const known = { iss: 'https://id.example.org', sub: '4711' };

afterEach(() => {
  vi.restoreAllMocks();
});

function providerWith(
  claims: unknown,
  admittedGroup: string | null = null,
  adminGroup: string | null = null,
  more: {
    readonly described?: unknown;
    readonly names?: Partial<ClaimNames>;
    readonly picture?: PictureConfiguration;
  } = {},
): OidcIdentityProvider {
  const { described, names, picture = null } = more;
  const client: OidcClient = {
    authorizationUrl: () => Promise.reject(new Error('nobody goes there')),
    redeem: () => Promise.resolve({ claims, refreshToken: 'first', accessToken: 'access' }),
    renew: () => Promise.resolve({ claims, refreshToken: 'second', accessToken: 'access' }),
    describe: () =>
      described instanceof Error ? Promise.reject(described) : Promise.resolve(described),
    endSessionUrl: () => Promise.resolve(null),
  };
  const claimNames = { ...usualClaims, ...names };
  return new OidcIdentityProvider({
    client,
    admittedGroup,
    adminGroup,
    claims: claimNames,
    picture,
  });
}

it('ZUG-01: with verified claims should give the identity with name and address', async () => {
  const provider = providerWith({
    ...known,
    ...{ name: 'Mira Sandhoff', email: 'mira@example.org', email_verified: true },
  });

  expect(await provider.identify(answer)).toEqual({
    issuer: known.iss,
    subject: known.sub,
    displayName: 'Mira Sandhoff',
    profile: {
      ...{ isNamed: true, email: 'mira@example.org', isEmailRefuted: false },
      ...{ admission: 'open', role: null, refreshToken: 'first' },
    },
  });
});

it.each([
  ['not verified', { email_verified: false }],
  ['not said to be verified', {}],
])('ZUG-01 AK5: with an address that is %s should not use it', async (_case, more) => {
  const provider = providerWith({ ...known, name: 'Mira', email: 'mira@example.org', ...more });

  const identity = await provider.identify(answer);

  expect(identity?.profile?.email).toBeNull();
});

const admissions: [string, string | null, Record<string, string[]>, Admission][] = [
  ['the group that is admitted', 'boards', { groups: ['staff', 'boards'] }, 'granted'],
  ['another group', 'boards', { groups: ['staff'] }, 'refused'],
  ['no group at all', 'boards', {}, 'refused'],
  ['a group while none decides', null, { groups: ['boards'] }, 'open'],
];

it.each(admissions)(
  'ZUG-01 AK5: with %s should say what the group means',
  async (_case, admitted, groups, expected) => {
    const identity = await providerWith({ ...known, ...groups }, admitted).identify(answer);

    expect(identity?.profile?.admission).toBe(expected);
  },
);

const roles: [string, Record<string, string[]>, Partial<AccountProfile>][] = [
  ['the group that administers', { groups: ['admins'] }, { role: 'admin', admission: 'granted' }],
  ['only the admitted group', { groups: ['boards'] }, { role: 'member', admission: 'granted' }],
  ['no group', {}, { role: 'member', admission: 'refused' }],
];

it.each(roles)(
  'VWC-08 AK1: with %s should say which role it gives',
  async (_case, groups, expected) => {
    const provider = providerWith({ ...known, ...groups }, 'boards', 'admins');

    expect((await provider.identify(answer))?.profile).toMatchObject(expected);
  },
);

it.each([
  ['a name', { name: ' Mira\nSandhoff ' }, 'Mira Sandhoff'],
  ['only a login', { name: ' ', preferred_username: 'mira.s' }, 'mira.s'],
  ['only an address', { email: 'mira@example.org' }, 'mira'],
  ['nothing', {}, '4711'],
  ['a very long name', { name: '🦊'.repeat(150) }, '🦊'.repeat(100)],
])('ZUG-01: with %s should show a name in one line', async (_case, claims, expected) => {
  const identity = await providerWith({ ...known, ...claims }).identify(answer);

  expect(identity?.displayName).toBe(expected);
});

it('ZUG-01: with claims in another form than expected should treat them as missing', async () => {
  const odd = { name: null, email: 'mira@example.org', email_verified: 'true', groups: 'boards' };

  const identity = await providerWith({ ...known, ...odd }, 'boards').identify(answer);

  expect(identity).toMatchObject({
    displayName: 'mira',
    profile: { email: null, admission: 'refused' },
  });
});

it('ZUG-01 AK2: with claims that name nobody should refuse them', async () => {
  await expect(providerWith({ iss: known.iss }).identify(answer)).rejects.toThrow();
});

it('ZUG-02 AK2: with a demo person picked should prove nothing', async () => {
  expect(await providerWith(known).identify({ person: 'mira' })).toBeNull();
});

it('VWC-08 AK2: with a renewal that brings no claims should keep what is known', async () => {
  expect(await providerWith(undefined).renew('first', known.sub)).toEqual({
    identity: null,
    refreshToken: 'second',
    failure: null,
  });
});

it('VWC-08 AK1: with a renewal should say what the groups mean now', async () => {
  const renewal = await providerWith({ ...known, groups: [] }, 'boards').renew('first', known.sub);

  expect(renewal?.identity?.profile?.admission).toBe('refused');
});

it.each([
  ['admits', 'boards', null],
  ['administers', null, 'admins'],
])(
  'VWC-08 AK2: with a group that %s and nothing said about it should confirm nobody',
  async (_case, admitted, admin) => {
    expect(await providerWith(undefined, admitted, admin).renew('first', known.sub)).toBeNull();
  },
);

it('VWC-08 AK1: with the groups only from the provider itself should go by them', async () => {
  const provider = providerWith(undefined, 'boards', 'admins', {
    described: { ...known, groups: ['boards'] },
  });

  const renewal = await provider.renew('first', known.sub);

  expect(renewal?.identity?.profile).toMatchObject({
    ...{ admission: 'granted', role: 'member', refreshToken: 'second' },
  });
});

it('VWC-08 AK1: with a renewal that names more than before should give nothing new', async () => {
  const claims = { ...known, email: 'mira@example.org', email_verified: true, groups: ['admins'] };

  const renewal = await providerWith(claims, 'boards', 'admins').renew('first', known.sub);

  expect(renewal?.identity?.profile).toMatchObject({ role: null, email: null });
});

it('VWC-08 AK2: with a renewal that leaves out the groups should let the account go on as it is', async () => {
  const provider = providerWith(known, 'boards', 'admins', { described: known });

  const renewal = await provider.renew('first', known.sub);

  expect(renewal?.identity?.profile).toMatchObject({ admission: 'open', role: null });
});

it('VWC-08 AK2: with nobody answering about the groups should bring the new secret all the same', async () => {
  const failure = new ProviderFailure('away');
  const provider = providerWith(known, 'boards', null, { described: failure });

  expect(await provider.renew('first', known.sub)).toEqual({
    identity: null,
    refreshToken: 'second',
    failure,
  });
});

it('ZUG-01: with other names for the claims should read those', async () => {
  const claims = {
    ...known,
    ...{ label: 'Mira Sandhoff', contact: 'mira@example.org', is_checked: true, roles: ['boards'] },
    ...{ name: 'Wrong', email: 'wrong@example.org', email_verified: true, groups: ['admins'] },
  };
  const names = {
    ...{ name: 'label', email: 'contact', emailVerified: 'is_checked', groups: 'roles' },
  };

  const identity = await providerWith(claims, 'boards', 'admins', { names }).identify(answer);

  expect(identity).toMatchObject({
    displayName: 'Mira Sandhoff',
    profile: { email: 'mira@example.org', admission: 'granted', role: 'member' },
  });
});

it('ZUG-01: with an ID token that says little should ask for the rest', async () => {
  const described = {
    ...known,
    name: 'Mira',
    email: 'mira@example.org',
    email_verified: true,
    groups: ['boards'],
  };

  const identity = await providerWith(known, 'boards', null, { described }).identify(answer);

  expect(identity).toMatchObject({
    displayName: 'Mira',
    profile: { email: 'mira@example.org', admission: 'granted' },
  });
});

it('ZUG-01 AK5: with an address from one answer and its verification from another should not use it', async () => {
  const described = { ...known, email: 'mira@example.org' };

  const provider = providerWith({ ...known, email_verified: true }, null, null, { described });

  const identity = await provider.identify(answer);

  expect(identity?.profile?.email).toBeNull();
});

it.each([
  ['another address', 'jonas@example.org', null],
  ['the same address', 'mira@example.org', 'mira@example.org'],
])(
  'ZUG-01 AK5: with an address in the ID token and %s verified by the other answer should count only the same one',
  async (_case, email, expected) => {
    const described = { ...known, email, email_verified: true, groups: ['boards'] };
    const claims = { ...known, email: 'mira@example.org' };

    const identity = await providerWith(claims, 'boards', null, { described }).identify(answer);

    expect(identity?.profile).toMatchObject({ email: expected, admission: 'granted' });
  },
);

it.each([
  ['the same address', { email: 'mira@example.org', email_verified: true }, 'mira@example.org'],
  ['another address', { email: 'jonas@example.org', email_verified: true }, null],
  ['no address', { email_verified: true }, null],
  ['the same address refuted', { email: 'mira@example.org', email_verified: false }, null],
  ['no answer', new Error('away'), null],
])(
  'ZUG-01 AK5: with an address in the ID token, no group needed and %s from the other answer should count only a verified one',
  async (_case, said, expected) => {
    const described = said instanceof Error ? said : { ...known, ...said };
    const claims = { ...known, email: 'mira@example.org' };

    const identity = await providerWith(claims, null, null, { described }).identify(answer);

    expect(identity?.profile).toMatchObject({ email: expected, admission: 'open' });
  },
);

it('VWC-08 AK3: with addresses nobody has verified should give one hint without the address', async () => {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  const names = { emailVerified: 'is_checked' };
  const provider = providerWith({ ...known, email: 'mira@example.org' }, null, null, { names });

  await provider.identify(answer);
  await provider.identify(answer);

  expect(warn.mock.calls).toEqual([
    ['identity provider has not said whether an address is verified', { claim: 'is_checked' }],
  ]);
});

it('ZUG-01: with nobody described and no group needed should do without an address', async () => {
  const provider = providerWith({ ...known, name: 'Mira' }, null, null, {
    described: new Error('refused'),
  });

  expect((await provider.identify(answer))?.profile).toMatchObject({
    ...{ email: null, admission: 'open' },
  });
});

it('ZUG-01: with nobody described although a group decides should trust nothing', async () => {
  const provider = providerWith(known, 'boards', null, { described: new Error('refused') });

  await expect(provider.identify(answer)).rejects.toThrow('refused');
});

it.each([
  ['signing in', (provider: OidcIdentityProvider) => provider.identify(answer)],
  ['a renewal', (provider: OidcIdentityProvider) => provider.renew('first', known.sub)],
])(
  'ZUG-01 AK5: with more groups than fit into the answer of %s should say so instead of guessing',
  async (_case, ask) => {
    const claims = { ...known, _claim_names: { groups: 'src1' }, _claim_sources: { src1: {} } };

    await expect(ask(providerWith(claims, 'boards', 'admins'))).rejects.toThrow(GroupsLeftOut);
  },
);

it('ZUG-01: with no groups named should give one hint with the name of the claim and nothing about people', async () => {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  const provider = providerWith({ ...known, name: 'Mira' }, 'boards');

  await provider.identify(answer);
  await provider.identify(answer);

  expect(warn.mock.calls).toEqual([['identity provider has named no groups', { claim: 'groups' }]]);
});

const fromClaim = { from: 'claim', claim: 'picture', hosts: ['photos.example.org'] } as const;
const address = 'https://photos.example.org/mira';

it.each([
  ['in the ID token', { picture: address }, undefined, { from: 'claim', url: new URL(address) }],
  ['only told when asked', {}, { picture: address }, { from: 'claim', url: new URL(address) }],
  ['nowhere', {}, {}, 'none'],
  ['nowhere, with nobody to ask', {}, undefined, 'none'],
  ['on another host', { picture: 'https://elsewhere.example.org/mira' }, {}, 'refused'],
])(
  'ZUG-01: with the address of the picture %s should say so',
  async (_case, more, described, expected) => {
    const claims = { ...known, email: 'mira@example.org', ...more };
    const provider = providerWith(claims, null, null, { described, picture: fromClaim });

    const identity = await provider.identify(answer);

    expect(await identity?.findPicture?.()).toEqual(expected);
  },
);

it('ZUG-01: with a provider that does not answer about the picture should sign in all the same', async () => {
  const more = { described: new Error('away'), picture: fromClaim };
  const provider = providerWith({ ...known, email: 'mira@example.org' }, null, null, more);

  const identity = await provider.identify(answer);

  expect(identity?.subject).toBe(known.sub);
  await expect(identity?.findPicture?.()).rejects.toThrow('away');
});

it('ZUG-01: with a fixed address for pictures should name it with the access token', async () => {
  const picture = { from: 'address', url: new URL(address) } as const;

  const identity = await providerWith(known, null, null, { picture }).identify(answer);

  expect(await identity?.findPicture?.()).toEqual({ ...picture, accessToken: 'access' });
});
