import { z } from 'zod';
import { idSchema, languageSchema, lineSchema } from './base.ts';
import { personRefSchema } from './http.ts';
import { rightSchema } from './rights.ts';

/** There is no link without an end. */
export const longestShareLinkMs = 90 * 24 * 60 * 60 * 1000;
export const guestNameCharacters = 60;

export const linkRightSchema = rightSchema.extract(['view', 'comment', 'edit']);
export type LinkRight = z.infer<typeof linkRightSchema>;

// Links

export const shareLinkSchema = z.object({
  id: idSchema,
  right: linkRightSchema,
  expiresAt: z.iso.datetime(),
  createdBy: personRefSchema,
  /** People who have come through the link, also those who have left. */
  usedBy: z.int().min(0),
  /** A replaced link admits nobody new, but everybody who came through it stays. */
  state: z.enum(['active', 'replaced', 'expired', 'revoked']),
});
export type ShareLink = z.infer<typeof shareLinkSchema>;

export const boardSharingSchema = z.object({
  links: z.array(shareLinkSchema),
  /** Everybody who may do more through a link than through an entry. */
  people: z.array(z.object({ person: personRefSchema, right: linkRightSchema, link: idSchema })),
  /** Highest right and longest validity of new links, as the organization wants it. */
  limits: z.object({ right: linkRightSchema, days: z.int().min(1).max(90) }),
});
export type BoardSharing = z.infer<typeof boardSharingSchema>;

/** The server refuses an end that has passed or is too far ahead. */
export const shareLinkCreateSchema = z.strictObject({
  right: linkRightSchema,
  expiresAt: z.iso.datetime(),
});
export type ShareLinkCreate = z.infer<typeof shareLinkCreateSchema>;

/** The only answer that contains the secret. */
export const createdLinkSchema = z.object({ link: shareLinkSchema, token: z.string().min(1) });
export type CreatedLink = z.infer<typeof createdLinkSchema>;

// Joining

/** Damaged secrets are allowed here, because they get the same answer as unknown ones. */
const tokenSchema = z.string().min(1).max(200);

export const invitationRequestSchema = z.strictObject({ token: tokenSchema });
export type InvitationRequest = z.infer<typeof invitationRequestSchema>;

/** What somebody with the secret learns before joining. */
export const invitationSchema = z.discriminatedUnion('state', [
  z.object({
    state: z.literal('open'),
    boardName: z.string(),
    invitedBy: z.string(),
    right: linkRightSchema,
    guests: z.enum(['allowed', 'sign_in_first']),
    /** For people whose browser asks for no language there is. */
    defaultLanguage: languageSchema.default('en'),
    you: z.enum(['signed_in', 'guest_of_this_link', 'unknown']),
  }),
  z.object({ state: z.literal('ended'), contact: z.string() }),
]);
export type Invitation = z.infer<typeof invitationSchema>;

/**
 * Everybody on the board sees the name. It needs a visible character and must not turn the direction
 * of the text around it, which could hide that somebody is a guest.
 */
const guestNameSchema = lineSchema(guestNameCharacters)
  .regex(/^[^\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]*$/u)
  // Some letters and symbols look like an empty space.
  .regex(/(?![\u115F\u1160\u2800\u3164\uFFA0])[\p{L}\p{N}\p{P}\p{S}]/u);

export const guestJoinSchema = z.strictObject({
  token: tokenSchema,
  name: guestNameSchema,
  language: languageSchema,
});
export type GuestJoin = z.infer<typeof guestJoinSchema>;

export const joinedSchema = z.object({ board: idSchema });
export type Joined = z.infer<typeof joinedSchema>;
