import { z } from 'zod';
import {
  type Right,
  type TeamRole,
  type AccessInput,
  type Access,
  isGuest,
  includes,
} from './rights.ts';

export const accessSourceSchema = z.enum([
  'owner',
  'administration',
  'team_role',
  'board_entry',
  'project_entry',
  'team_default',
  'link',
  'none',
]);

export type AccessSource = z.infer<typeof accessSourceSchema>;

/** The only rule for the right to a board. */
export function accessOf(input: AccessInput): Access {
  const { account, place, link, isWorkshopOpen } = input;
  const role = roleAtBoard(input);
  if (role !== null) return role;

  const { right: own, source } = mostSpecificEntry(input);
  const isBanned = own === 'none' && (source === 'board_entry' || source === 'project_entry');
  if (isBanned) return { right: 'none', source, needsReason: false };

  // Links and workshops raise a right and never lower it.
  const isRaised = link !== null && !includes(own, link);
  const raised = isRaised ? link : own;
  const right = isWorkshopOpen && raised === 'comment' ? 'edit' : raised;
  return {
    right: atMostEditForGuests(right, { account, place }),
    source: isRaised ? 'link' : source,
    needsReason: false,
  };
}

export function effectiveRight(input: AccessInput): Right {
  return accessOf(input).right;
}

/** What owners and administrators have, whatever an entry says. */
function roleAtBoard(input: AccessInput): Access | null {
  const { account, place } = input;
  const highest = isGuest(account.role) ? 'edit' : 'full';
  if (place.type === 'personal') {
    if (place.owner !== account.id) return null;
    return { right: highest, source: 'owner', needsReason: false };
  }
  if (place.role === 'owner' || place.role === 'admin') {
    return { right: highest, source: 'team_role', needsReason: false };
  }
  if (account.role !== 'owner' && account.role !== 'admin') return null;
  return roleOfAdministration(place.role, input);
}

function roleOfAdministration(
  teamRole: TeamRole | null,
  { entry, projectEntry, hasReason }: AccessInput,
): Access {
  const source = 'administration';
  const belongsToBoard = teamRole !== null || (entry ?? projectEntry ?? 'none') !== 'none';
  if (belongsToBoard) return { right: 'full', source, needsReason: false };
  // A reason counts for a short time, so it never allows to give or take rights that last longer.
  return { right: hasReason ? 'edit' : 'none', source, needsReason: !hasReason };
}

function mostSpecificEntry({
  place,
  entry,
  projectEntry,
}: AccessInput): Pick<Access, 'right' | 'source'> {
  if (entry !== null) return { right: entry, source: 'board_entry' };
  if (projectEntry !== null) return { right: projectEntry, source: 'project_entry' };
  if (place.type === 'team' && place.role === 'member') {
    return { right: place.memberDefault, source: 'team_default' };
  }
  return { right: 'none', source: 'none' };
}

function atMostEditForGuests(
  right: Right,
  { account, place }: Pick<AccessInput, 'account' | 'place'>,
): Right {
  const isGuestHere = isGuest(account.role) || (place.type === 'team' && place.role === 'guest');
  return isGuestHere && includes(right, 'edit') ? 'edit' : right;
}
