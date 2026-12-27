import { z } from 'zod';
import { idSchema, lineSchema } from './base.ts';
import { personColors } from './colors.ts';
import { limits } from './limits.ts';
import { personRefSchema } from './person-ref.ts';
import { accessSourceSchema, rightSchema, teamRoleSchema } from './rights.ts';

// Teams

/** Own signs, drawn like the icons. A team is never recognised by its colour alone. */
export const teamSigns = [
  'anchor',
  'bell',
  'bridge',
  'kite',
  'key',
  'lamp',
  'leaf',
  'moon',
  'mountain',
  'sun',
  'tree',
  'wave',
] as const;
export const teamSignSchema = z.enum(teamSigns);
export type TeamSign = z.infer<typeof teamSignSchema>;

const teamLook = {
  name: lineSchema(limits.teamNameCharacters).min(1),
  color: z.enum(personColors),
  sign: teamSignSchema,
};

export const teamCreateSchema = z.strictObject(teamLook);
export type TeamCreate = z.infer<typeof teamCreateSchema>;

export const teamPatchSchema = teamCreateSchema.exactPartial();
export type TeamPatch = z.infer<typeof teamPatchSchema>;

export const teamSchema = z.object({
  id: idSchema,
  name: z.string(),
  color: z.enum(personColors),
  sign: teamSignSchema,
  /** Of the reader. `null` for the administration of the organization, from outside the team. */
  role: teamRoleSchema.nullable(),
});
export type Team = z.infer<typeof teamSchema>;

export const teamsSchema = z.object({ teams: z.array(teamSchema) });

export const teamMembersSchema = z.object({
  members: z.array(z.object({ person: personRefSchema, role: teamRoleSchema })),
});
export type TeamMembers = z.infer<typeof teamMembersSchema>;

export const teamMemberChangeSchema = z.strictObject({ role: teamRoleSchema });
export type TeamMemberChange = z.infer<typeof teamMemberChangeSchema>;

const entryAtSchema = z.object({ id: idSchema, name: z.string(), right: rightSchema });

/** Entries of a person at boards and projects of the team. They end when the person leaves. */
export const teamLeavingSchema = z.object({
  boards: z.array(entryAtSchema),
  projects: z.array(entryAtSchema),
});
export type TeamLeaving = z.infer<typeof teamLeavingSchema>;

// Projects

export const projectChangeSchema = z.strictObject({
  name: lineSchema(limits.projectNameCharacters).min(1),
});
export type ProjectChange = z.infer<typeof projectChangeSchema>;

export const projectSchema = z.object({ id: idSchema, name: z.string() });
export type Project = z.infer<typeof projectSchema>;

export const projectsSchema = z.object({ projects: z.array(projectSchema) });

export const projectAccessSchema = z.object({
  entries: z.array(z.object({ person: personRefSchema, right: rightSchema })),
});
export type ProjectAccess = z.infer<typeof projectAccessSchema>;

// Places of boards

export const placeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('personal'), owner: personRefSchema }),
  z.object({
    type: z.literal('team'),
    team: teamSchema.omit({ role: true }),
    project: projectSchema.nullable(),
  }),
]);
export type Place = z.infer<typeof placeSchema>;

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

/** Who gets access and who loses it if the board moves. The lists can be shorter than the counts. */
export const placePreviewSchema = z.object({
  /** What every member of the team may do there. `null` for personal boards. */
  memberDefault: rightSchema.nullable(),
  gain: z.array(personRefSchema).max(limits.itemsPerPage),
  lose: z.array(personRefSchema).max(limits.itemsPerPage),
  gainCount: z.int(),
  loseCount: z.int(),
});
export type PlacePreview = z.infer<typeof placePreviewSchema>;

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
    }),
  ),
});
export type AccessList = z.infer<typeof accessListSchema>;

export const accessChangeSchema = z.strictObject({ right: rightSchema });
export type AccessChange = z.infer<typeof accessChangeSchema>;

export const memberDefaultChangeSchema = z.strictObject({ memberDefault: rightSchema });
export type MemberDefaultChange = z.infer<typeof memberDefaultChangeSchema>;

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
