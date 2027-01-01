import {
  accessOf,
  effectiveRight,
  type AccessInput,
  type AccessSource,
  type Id,
  type PersonRole,
  type Right,
  type TeamRole,
} from '@zukumi/model';
import type { LinkRight } from '@zukumi/model/service';
import { earliest } from './earliest.ts';

export interface CurrentRight {
  /** What the person may do with the contents right now. */
  readonly right: Right;
  /** The same without links, an open workshop and a reason, which end by themselves. */
  readonly lasting: Right;
  /** The lasting right if there were no entry at the board. */
  readonly withoutEntry: Right;
  /** Why the person has a right. */
  readonly source: AccessSource;
  /** The administration may edit after giving a reason. Until then the right is `none`. */
  readonly needsReason: boolean;
  /** The administration only has the right for a short time, because it has given a reason. */
  readonly isVisit: boolean;
  /** When the right changes by itself, because what it comes from ends. */
  readonly until: Date | null;
  /** The link the right comes from. `null` if the person has it anyway. */
  readonly link: Id | null;
  /** What the strongest link allows, even if the person has the right anyway. */
  readonly byLink: LinkRight | null;
  /** What remains right now without the strongest link, through another one or anything else. */
  readonly withoutLink: Right;
}

export const noAccess: CurrentRight = {
  right: 'none',
  lasting: 'none',
  withoutEntry: 'none',
  source: 'none',
  needsReason: false,
  isVisit: false,
  until: null,
  link: null,
  byLink: null,
  withoutLink: 'none',
};

/** Everything about a person and a board that decides about the right. */
export interface RightRow {
  readonly board: Id;
  readonly id: Id;
  readonly role: PersonRole;
  readonly owner: Id | null;
  readonly memberDefault: Right | null;
  readonly teamRole: TeamRole | null;
  readonly entry: Right | null;
  readonly projectEntry: Right | null;
  readonly reasonEndsAt: Date | null;
  readonly linkId: Id | null;
  readonly linkRight: LinkRight | null;
  /** Of the strongest one after that. */
  readonly nextLinkRight: LinkRight | null;
  readonly linkChangesAt: Date | null;
  readonly openUntil: Date | null;
}

export function currentRightOf(row: RightRow): CurrentRight {
  const { id, role, entry, projectEntry, linkRight, openUntil, reasonEndsAt } = row;
  const input: AccessInput = {
    account: { id, role },
    place: placeOf(row),
    entry,
    projectEntry,
    link: linkRight,
    isWorkshopOpen: openUntil !== null,
    hasReason: reasonEndsAt !== null,
  };
  const { right, source, needsReason } = accessOf(input);
  const lasting = { ...input, link: null, isWorkshopOpen: false, hasReason: false };
  const needsLink = right !== effectiveRight({ ...input, link: null });
  const isVisit = !needsReason && accessOf({ ...input, hasReason: false }).needsReason;
  return {
    right,
    lasting: effectiveRight(lasting),
    withoutEntry: effectiveRight({ ...lasting, entry: null }),
    source,
    needsReason,
    isVisit,
    // Link and workshop may give the same right, so the one that ends first may change nothing.
    until: earliest([row.linkChangesAt, openUntil, isVisit ? reasonEndsAt : null]),
    link: needsLink ? row.linkId : null,
    byLink: linkRight,
    withoutLink: effectiveRight({ ...input, link: row.nextLinkRight }),
  };
}

/** The database makes sure that a board has either an owner or a team with a default. */
function placeOf({ owner, memberDefault, teamRole }: RightRow): AccessInput['place'] {
  return owner === null
    ? { type: 'team', role: teamRole, memberDefault: memberDefault ?? 'none' }
    : { type: 'personal', owner };
}
