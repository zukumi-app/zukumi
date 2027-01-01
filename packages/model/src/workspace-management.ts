import { z } from 'zod';
import { idSchema, lineSchema } from './base.ts';
import { personColors } from './colors.ts';
import { limits } from './limits.ts';
import { personRefSchema } from './person-ref.ts';
import { rightSchema, teamRoleSchema } from './rights.ts';
import { accessSourceSchema } from './access.ts';
import { linkRightSchema } from './sharing.ts';
import { teamSignSchema, moreTeamSigns, teamSchema, projectSchema } from './workspace.ts';

/** What stands for the team instead of its sign. `letters` are those its name begins with. */
export const teamIconSchema = z.enum(['letters', ...moreTeamSigns]);

export type TeamIcon = z.infer<typeof teamIconSchema>;

const teamLook = {
  name: lineSchema(limits.teamNameCharacters).min(1),
  color: z.enum(personColors),
  sign: teamSignSchema,
  /** `null` shows the sign. */
  icon: teamIconSchema.nullable().exactOptional(),
};

export const teamCreateSchema = z.strictObject(teamLook);

export type TeamCreate = z.infer<typeof teamCreateSchema>;

export const teamPatchSchema = teamCreateSchema.exactPartial();

export type TeamPatch = z.infer<typeof teamPatchSchema>;

export const teamsSchema = z.object({ teams: z.array(teamSchema) });

export const teamMembersSchema = z.object({
  members: z.array(z.object({ person: personRefSchema, role: teamRoleSchema })),
  /**
   * Guests of the organisation, who can only be guests in a team, whether they are in this one or not.
   * Only for those who may change the members.
   */
  guests: z.array(idSchema).default([]),
});

export type TeamMembers = z.infer<typeof teamMembersSchema>;

export const teamMemberChangeSchema = z.strictObject({ role: teamRoleSchema });

export type TeamMemberChange = z.infer<typeof teamMemberChangeSchema>;

const entryAtSchema = z.object({ id: idSchema, name: z.string(), right: rightSchema });

/** What a person has at single boards and projects of the team, and what becomes of it when they leave. */
export const teamLeavingSchema = z.object({
  boards: z.array(entryAtSchema),
  projects: z.array(entryAtSchema),
  /** Boards that stay open to the person through a link, with what they may still do there. */
  staying: z.array(entryAtSchema).default([]),
});

export type TeamLeaving = z.infer<typeof teamLeavingSchema>;

// Projects

export const projectChangeSchema = z.strictObject({
  name: lineSchema(limits.projectNameCharacters).min(1),
});

export type ProjectChange = z.infer<typeof projectChangeSchema>;

export const projectsSchema = z.object({ projects: z.array(projectSchema) });

export const projectAccessSchema = z.object({
  entries: z.array(z.object({ person: personRefSchema, right: rightSchema })),
});

export type ProjectAccess = z.infer<typeof projectAccessSchema>;

export const placeChoiceSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('personal') }),
  z.strictObject({ type: z.literal('team'), team: idSchema, project: idSchema.nullable() }),
]);

export type PlaceChoice = z.infer<typeof placeChoiceSchema>;

/** Without a default the former one stays, and a board new to teams can be edited by the members. */
export const placeChangeSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('personal') }),
  z.strictObject({
    type: z.literal('team'),
    team: idSchema,
    project: idSchema.nullable(),
    memberDefault: rightSchema.exactOptional(),
  }),
]);

export type PlaceChange = z.infer<typeof placeChangeSchema>;

/** Everybody who keeps access if the board moves, but with another right. */
const rightShiftSchema = z.object({
  before: rightSchema,
  after: rightSchema,
  people: z.array(personRefSchema).max(limits.itemsPerPage),
  count: z.int(),
});

/** Whose access changes if the board moves, and how. The lists can be shorter than the counts. */
export const placePreviewSchema = z.object({
  /** What every member of the team may do there. `null` for personal boards. */
  memberDefault: rightSchema.nullable(),
  gain: z.array(personRefSchema).max(limits.itemsPerPage),
  lose: z.array(personRefSchema).max(limits.itemsPerPage),
  gainCount: z.int(),
  loseCount: z.int(),
  /** Missing from servers that do not compare rights yet. */
  shifts: z.array(rightShiftSchema).exactOptional(),
});

export type PlacePreview = z.infer<typeof placePreviewSchema>;

/** The same place for several boards. */
export const placeOfBoardsSchema = z.strictObject({
  boards: z.array(idSchema).min(1).max(limits.boardsAtOnce),
  place: placeChangeSchema,
});

export type PlaceOfBoards = z.infer<typeof placeOfBoardsSchema>;

export const placePreviewsSchema = z.object({
  previews: z.array(
    z.object({
      board: idSchema,
      /** `null` if the person may not take the board there. */
      preview: placePreviewSchema.nullable(),
    }),
  ),
});

export type PlacePreviews = z.infer<typeof placePreviewsSchema>;

// Access

export const accessListSchema = z.object({
  /** What every member of the team may do. `null` for personal boards. */
  memberDefault: rightSchema.nullable(),
  /** Members who have nothing but this. */
  memberCount: z.int(),
  /** Everybody else, with the reason for their right. */
  entries: z.array(
    z.object({
      person: personRefSchema,
      right: rightSchema,
      source: accessSourceSchema,
      /** Entry at this board. `none` is a ban, `null` if the right comes from elsewhere only. */
      entry: rightSchema.nullable(),
      /** Whether the person could get access again after losing it. Their domain may not be allowed. */
      canReturn: z.boolean().default(true),
      /** Whether some access remains once the entry is gone, for example through the team. */
      staysWithoutEntry: z.boolean().default(false),
      /** What a link the person has used allows, whatever the entry says. Only a ban counts more. */
      linkRight: linkRightSchema.nullable().default(null),
    }),
  ),
});

export type AccessList = z.infer<typeof accessListSchema>;

export const accessChangeSchema = z.strictObject({ right: rightSchema });

export type AccessChange = z.infer<typeof accessChangeSchema>;

/**
 * What the person saw who changes or removes the entry of somebody. Part of the address, because older
 * servers refuse additions to the change itself. Older tabs do not say.
 */
export const entrySeenSchema = z.strictObject({
  before: z.union([rightSchema, z.literal('no_entry')]).exactOptional(),
});

export type EntrySeen = z.infer<typeof entrySeenSchema>;

export const memberDefaultChangeSchema = z.strictObject({ memberDefault: rightSchema });

export type MemberDefaultChange = z.infer<typeof memberDefaultChangeSchema>;

/**
 * What the person saw who changes the default. Part of the address, because older servers refuse
 * additions to the change itself. Older tabs do not say.
 */
export const memberDefaultSeenSchema = z.strictObject({
  team: idSchema.exactOptional(),
  before: rightSchema.exactOptional(),
});

export type MemberDefaultSeen = z.infer<typeof memberDefaultSeenSchema>;

/** Codes instead of a text, so that no names or contents end up in the audit log. */
export const accessReasonSchema = z.enum(['owner_absent', 'support_request', 'security', 'legal']);

export type AccessReason = z.infer<typeof accessReasonSchema>;

export const reasonGivenSchema = z.strictObject({ reason: accessReasonSchema });

export type ReasonGiven = z.infer<typeof reasonGivenSchema>;

// Inviting people of the organization

const invitedRightSchema = rightSchema.exclude(['none']);

/** By account, or by an address for people the inviter does not find by name. */
export const accessInvitationSchema = z.union([
  z.strictObject({ person: idSchema, right: invitedRightSchema }),
  z.strictObject({ email: z.email().max(254), right: invitedRightSchema }),
]);

export type AccessInvitation = z.infer<typeof accessInvitationSchema>;

/** The right the person has now. It can be higher than the wish, or `none` with a ban. */
export const invitedPersonSchema = z.object({ person: personRefSchema, right: rightSchema });

export type InvitedPerson = z.infer<typeof invitedPersonSchema>;

// Asking for access

export const accessRequestCreateSchema = z.strictObject({ board: idSchema });

export type AccessRequestCreate = z.infer<typeof accessRequestCreateSchema>;

export const accessRequestsSchema = z.object({
  requests: z.array(z.object({ id: idSchema, person: personRefSchema, at: z.iso.datetime() })),
});

export type AccessRequests = z.infer<typeof accessRequestsSchema>;

/** `null` declines. */
export const accessAnswerSchema = z.strictObject({
  right: rightSchema.exclude(['none']).nullable(),
});

export type AccessAnswer = z.infer<typeof accessAnswerSchema>;
