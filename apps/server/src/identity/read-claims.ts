import { z } from 'zod';
import type { ClaimNames } from './claim-names.ts';

/** Counts whole characters, so that none is cut in half. */
const longestLine = /^.{0,100}/u;

/** Who it is has to be certain. Anything else that is unreadable counts as not said. */
const personSchema = z.object({ iss: z.string().min(1), sub: z.string().min(1).max(255) });
const textSchema = z.string().optional().catch(undefined);
const emailSchema = z.email().max(320).optional().catch(undefined);
const verifiedSchema = z.boolean().optional().catch(undefined);
const groupsSchema = z.array(z.string()).nullable().catch(null);
/** Where OpenID Connect names claims that are not in the answer itself. */
const elsewhereSchema = z.record(z.string(), z.unknown()).catch({});

export interface PersonClaims {
  readonly issuer: string;
  readonly subject: string;
  readonly displayName: string;
  readonly isNamed: boolean;
  readonly email: string | null;
  readonly isEmailRefuted: boolean;
  /** `null` if the provider has not said anything about groups. */
  readonly groups: readonly string[] | null;
  /** The person has groups, but the answer only says so. */
  readonly areGroupsLeftOut: boolean;
}

/** The provider has more groups for somebody than it puts into its answer. */
export class GroupsLeftOut extends Error {
  override readonly name = 'GroupsLeftOut';

  constructor() {
    super('The identity provider has left out the groups');
  }
}

/** Throws if the claims do not say who it is. */
export function readClaims(
  claims: Readonly<Record<string, unknown>>,
  names: ClaimNames,
): PersonClaims {
  const { iss: issuer, sub: subject } = personSchema.parse(claims);
  const name = inOneLine(textSchema.parse(claims[names.name]));
  const email = emailSchema.parse(claims[names.email]);
  const isVerified = verifiedSchema.parse(claims[names.emailVerified]);
  const login = inOneLine(textSchema.parse(claims['preferred_username']));
  // The subject says little, but nobody stays without a name.
  const hints = [name, login, inOneLine(email?.split('@', 1)[0]), inOneLine(subject)];
  return {
    issuer,
    subject,
    displayName: hints.find((each) => each !== '') ?? subject,
    isNamed: name !== '',
    email: isVerified === true && email !== undefined ? email : null,
    isEmailRefuted: isVerified === false,
    groups: groupsSchema.parse(claims[names.groups] ?? null),
    areGroupsLeftOut: names.groups in elsewhereSchema.parse(claims['_claim_names']),
  };
}

function inOneLine(text = ''): string {
  const line = text
    .toWellFormed()
    .replaceAll(/\p{Cc}+/gu, ' ')
    .trim();
  return longestLine.exec(line)?.[0] ?? '';
}
