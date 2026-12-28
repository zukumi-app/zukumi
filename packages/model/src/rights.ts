import { z } from 'zod';
import type { Id } from './base.ts';
import type { AccessSource } from './access.ts';

/** In ascending order. */
const rights = ['none', 'view', 'comment', 'edit', 'full'] as const;

export const rightSchema = z.enum(rights);

export type Right = z.infer<typeof rightSchema>;

/** From which right on people are offered to export a board. */
export const exportRightSchema = rightSchema.extract(['view', 'edit']);

export type ExportRight = z.infer<typeof exportRightSchema>;

export const roleSchema = z.enum(['owner', 'admin', 'member', 'guest']);

export type Role = z.infer<typeof roleSchema>;

/** Also covers guests without an account, who came through a link. */
export const personRoleSchema = z.enum([...roleSchema.options, 'link_guest']);

export type PersonRole = z.infer<typeof personRoleSchema>;

export const teamRoleSchema = z.enum(['owner', 'admin', 'member', 'guest']);

export type TeamRole = z.infer<typeof teamRoleSchema>;

export interface AccessInput {
  account: { id: Id; role: PersonRole };
  place:
    | { type: 'personal'; owner: Id }
    /** With the role of the account in the team and what the board gives to every member. */
    | { type: 'team'; role: TeamRole | null; memberDefault: Right };
  /** Entry of the account at the board. `none` is a ban, `null` stands for no entry. */
  entry: Right | null;
  /** The same at the project of the board. */
  projectEntry: Right | null;
  /** Highest right of the valid links this person has opened. */
  link: Right | null;
  /** The facilitator lets everybody who may comment also edit, for this workshop. */
  isWorkshopOpen: boolean;
  /** The administration has said a short time ago why it needs to see the board. */
  hasReason: boolean;
}

export interface Access {
  right: Right;
  /** Why the person has the right. */
  source: AccessSource;
  /** The contents stay closed until a reason is given. Name, place and rights may be seen. */
  needsReason: boolean;
}

export function isGuest(role: PersonRole): boolean {
  return role === 'guest' || role === 'link_guest';
}

export type BoardAction =
  | 'view'
  | 'show_pointer'
  | 'vote'
  | 'react'
  | 'comment'
  | 'edit_objects'
  | 'change_board'
  | 'protect'
  | 'delete_comments'
  | 'manage_access'
  | 'change_settings'
  | 'delete_board'
  | 'see_history'
  | 'erase_history'
  | 'save_template';

const neededRights = {
  view: 'view',
  show_pointer: 'view',
  vote: 'comment',
  react: 'comment',
  comment: 'comment',
  edit_objects: 'edit',
  /** Its name. */
  change_board: 'edit',
  protect: 'full',
  /** Those of others. Everybody may delete their own. */
  delete_comments: 'full',
  manage_access: 'full',
  /** What applies to everybody on the board. */
  change_settings: 'full',
  delete_board: 'full',
  see_history: 'edit',
  erase_history: 'full',
  save_template: 'full',
} as const satisfies Record<BoardAction, Right>;

export function can(right: Right, action: BoardAction): boolean {
  return includes(right, neededRights[action]);
}

/** Only decides what is offered: whoever sees a board can always copy what is on the screen. */
export function mayExport(right: Right, needed: ExportRight): boolean {
  return includes(right, needed);
}

export interface ModerationInput {
  right: Right;
  isGuest: boolean;
  /** Named as a facilitator of this board. */
  isNamed: boolean;
  /** Who may moderate this board: everybody who may edit, or only the named ones. */
  mode: 'editors' | 'named';
  /** The administration is only here for a short time, to look and to correct. */
  isVisit: boolean;
}

export function mayModerate(input: ModerationInput): boolean {
  const { right, isNamed, mode, isVisit } = input;
  if (isVisit) return false;
  if (right === 'full') return true;
  return includes(right, 'edit') && (isNamed || (mode === 'editors' && !input.isGuest));
}

export interface ControlInput {
  person: Id;
  right: Right;
  mayModerate: boolean;
  moderator: { id: Id; isAway: boolean } | null;
}

/** Control over timer, round, vote and agenda right now. */
export function mayControl(input: ControlInput): boolean {
  const { person, right, moderator } = input;
  if (right === 'full') return true;
  return input.mayModerate && (moderator === null || moderator.isAway || moderator.id === person);
}

/** Whether a right allows everything another one does. */
export function includes(right: Right, needed: Right): boolean {
  return rights.indexOf(right) >= rights.indexOf(needed);
}
