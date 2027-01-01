import { Logger } from '@nestjs/common';
import type { DemoPerson } from '@zukumi/model/service';
import { z } from 'zod';
import type { PictureSource } from '../account-pictures/download-picture.ts';
import { pictureSourceOf } from '../account-pictures/picture-source.ts';
import type { PictureConfiguration } from '../config.ts';
import { describeError } from '../log.ts';
import type { AccountProfile, ExternalIdentity, IdentityProvider } from './identity-provider.ts';
import type { OidcSettings, Vouched } from './oidc-client.ts';
import { ProviderAnswer } from './provider-answer.ts';
import { ProviderFailure } from './provider-failure.ts';
import { GroupsLeftOut, readClaims, type PersonClaims } from './read-claims.ts';

const claimsSchema = z.record(z.string(), z.unknown());
type Claims = z.infer<typeof claimsSchema>;

/** The provider still knows the person. */
export interface Renewal {
  /** `null` if it has said nothing new about them. */
  readonly identity: ExternalIdentity | null;
  /** Replaces the one before, which may work no longer. */
  readonly refreshToken: string;
  /** Why nobody can tell yet whether the groups still let the person in. `null` if nothing is open. */
  readonly failure: ProviderFailure | null;
}

type Profiled = Required<Pick<ExternalIdentity, 'profile'>>;

/** Signs in whoever the provider vouches for. */
export class OidcIdentityProvider implements IdentityProvider {
  readonly persons: readonly DemoPerson[] = [];
  readonly #logger = new Logger(OidcIdentityProvider.name);
  readonly #settings: OidcSettings;
  readonly #needsGroups: boolean;
  /** Somebody without groups is nothing special, so one hint at a possibly wrong setting is enough. */
  #hasLookedForGroups = false;
  #hasMissedVerification = false;

  constructor(settings: OidcSettings) {
    this.#settings = settings;
    this.#needsGroups = settings.admittedGroup !== null || settings.adminGroup !== null;
  }

  /** Throws if the answer cannot be trusted. */
  async identify(input: unknown): Promise<ExternalIdentity | null> {
    if (!(input instanceof ProviderAnswer)) return null;
    const vouched = await this.#settings.client.redeem(input.callback, input.checks);
    const claims = claimsSchema.parse(vouched.claims);
    const { sub } = z.object({ sub: z.string() }).parse(claims);
    const complete = await this.#complete(claims, vouched, sub);
    const identity = this.#identityOf(complete, vouched.refreshToken);
    const { picture } = this.#settings;
    if (picture === null) return identity;
    return {
      ...identity,
      findPicture: () => this.#findPicture(picture, complete, { ...vouched, subject: sub }),
    };
  }

  /** Throws if the provider does not answer, because that says nothing about the picture. */
  async #findPicture(
    picture: PictureConfiguration,
    claims: Claims,
    { accessToken, subject }: Pick<Vouched, 'accessToken'> & { readonly subject: string },
  ): Promise<PictureSource | 'none' | 'refused'> {
    const source = pictureSourceOf(picture, { claims, accessToken });
    if (source !== 'none') return source;
    const described = await this.#settings.client.describe(accessToken, subject);
    if (described === undefined) return 'none';
    return pictureSourceOf(picture, { claims: claimsSchema.parse(described), accessToken });
  }

  /**
   * `null` if the provider refuses, or if groups decide and it says nothing at all. Throws if it does
   * not answer, or if the answer cannot be trusted. Takes rights away, but gives none.
   */
  async renew(refreshToken: string, subject: string): Promise<Renewal | null> {
    const renewed = await this.#settings.client.renew(refreshToken);
    if (renewed === null) return null;
    const next = renewed.refreshToken ?? refreshToken;
    const nothingNew: Renewal = { identity: null, refreshToken: next, failure: null };
    if (renewed.claims === undefined && !this.#needsGroups) return nothingNew;
    const given = renewed.claims === undefined ? null : claimsSchema.parse(renewed.claims);
    const more = this.#lacksGroups(given) ? await this.#tryToDescribe(renewed, subject) : null;
    if (more instanceof ProviderFailure) return { ...nothingNew, failure: more };
    if (given === null && more === null) return null;
    return { ...nothingNew, identity: this.#knownOf(this.#merged(given, more), next) };
  }

  /**
   * Only signing in gives rights, and an address can give some as well. Without a word about groups, an
   * account goes on as it is.
   */
  #knownOf(claims: Claims, refreshToken: string): ExternalIdentity {
    const { profile, ...person } = this.#identityOf(claims, refreshToken);
    const { admission, role } = profile;
    const rights = this.#lacksGroups(claims)
      ? ({ admission: 'open', role: null } as const)
      : { admission, role: role === 'admin' ? null : role };
    return { ...person, profile: { ...profile, email: null, ...rights } };
  }

  async #tryToDescribe(
    { accessToken }: Vouched,
    subject: string,
  ): Promise<Claims | ProviderFailure | null> {
    try {
      return await this.#describe(accessToken, subject, true);
    } catch (error) {
      if (error instanceof ProviderFailure) return error;
      throw error;
    }
  }

  #lacksGroups(claims: Claims | null): boolean {
    return this.#needsGroups && claims?.[this.#settings.claims.groups] === undefined;
  }

  /** Some providers say most things only when asked. What the ID token says comes first. */
  async #complete(claims: Claims, { accessToken }: Vouched, subject: string): Promise<Claims> {
    const needsMore = this.#lacksGroups(claims);
    const { email, emailVerified } = this.#settings.claims;
    const saysAll = claims[email] !== undefined && claims[emailVerified] !== undefined;
    if (!needsMore && saysAll) return claims;
    return this.#merged(claims, await this.#describe(accessToken, subject, needsMore));
  }

  /** What an answer says about an address counts only for the very same address. */
  #merged(claims: Claims | null, more: Claims | null): Claims {
    if (claims === null || more === null) return { ...more, ...claims };
    const { email, emailVerified } = this.#settings.claims;
    if (claims[email] === undefined) return { ...more, ...without(claims, emailVerified) };
    if (claims[email] === more[email]) return { ...more, ...claims };
    return { ...without(more, emailVerified), ...claims };
  }

  /** Without an address, everything goes on. Without the groups, nobody can tell who may sign in. */
  async #describe(accessToken: string, subject: string, isNeeded: boolean): Promise<Claims | null> {
    try {
      const described = await this.#settings.client.describe(accessToken, subject);
      return described === undefined ? null : claimsSchema.parse(described);
    } catch (error) {
      if (isNeeded) throw error;
      this.#logger.warn('identity provider describes nobody', describeError(error));
      return null;
    }
  }

  #identityOf(given: Claims, refreshToken: string | null): ExternalIdentity & Profiled {
    this.#noteVerification(given);
    const claims = readClaims(given, this.#settings.claims);
    const { issuer, subject, displayName, isNamed, email, isEmailRefuted } = claims;
    return {
      issuer,
      subject,
      displayName,
      profile: { isNamed, email, isEmailRefuted, ...this.#rightsOf(claims), refreshToken },
    };
  }

  /** Without it, an address neither makes the first owner nor fits an allowed domain. */
  #noteVerification(claims: Claims): void {
    const { email, emailVerified: claim } = this.#settings.claims;
    if (claims[email] === undefined || claims[claim] !== undefined) return;
    if (this.#hasMissedVerification) return;
    this.#hasMissedVerification = true;
    this.#logger.warn('identity provider has not said whether an address is verified', { claim });
  }

  #rightsOf({
    groups,
    areGroupsLeftOut,
  }: PersonClaims): Pick<AccountProfile, 'admission' | 'role'> {
    const { admittedGroup, adminGroup } = this.#settings;
    if (this.#needsGroups) this.#noteGroups(groups, areGroupsLeftOut);
    const isAdmin = adminGroup !== null && groups?.includes(adminGroup) === true;
    const isAdmitted =
      isAdmin || (admittedGroup !== null && groups?.includes(admittedGroup) === true);
    const otherwise = admittedGroup === null ? 'open' : 'refused';
    return {
      admission: isAdmitted ? 'granted' : otherwise,
      role: adminGroup === null ? null : roleOf(isAdmin),
    };
  }

  /** Throws if the person has groups that are not named, because then nobody can say which. */
  #noteGroups(groups: readonly string[] | null, areGroupsLeftOut: boolean): void {
    if (groups === null && areGroupsLeftOut) throw new GroupsLeftOut();
    if (groups === null && !this.#hasLookedForGroups) {
      const claim = this.#settings.claims.groups;
      this.#logger.warn('identity provider has named no groups', { claim });
    }
    this.#hasLookedForGroups = true;
  }
}

function roleOf(isAdmin: boolean): 'admin' | 'member' {
  return isAdmin ? 'admin' : 'member';
}

function without(claims: Claims, name: string): Claims {
  return Object.fromEntries(Object.entries(claims).filter(([key]) => key !== name));
}
