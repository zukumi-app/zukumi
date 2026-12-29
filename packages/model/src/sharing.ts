import { z } from 'zod';
import { idSchema, languageSchema, lineSchema } from './base.ts';
import { personRefSchema } from './http.ts';
import { rightSchema } from './rights.ts';

/** There is no link without an end. The administration can lower this. */
export const longestLinkDays = 365;
/** How long a link is valid, unless its creator decides otherwise. */
export const usualLinkDays = 90;
/** Tabs of 0.1 refuse answers with a longer validity, so they are told this one at most. */
export const longestLinkDaysInOldTabs = 90;
export const guestNameCharacters = 60;
/** How long a link waits for the first person, unless its creator decides otherwise. */
export const usualUnusedHours = 72;
/** A link need never lapse before its end. */
export const longestUnusedHours = longestLinkDays * 24;

export const linkRightSchema = rightSchema.extract(['view', 'comment', 'edit']);
export type LinkRight = z.infer<typeof linkRightSchema>;

// Links

export const shareLinkSchema = z.object({
  id: idSchema,
  /** What it gives now, within the limit of the organization. */
  right: linkRightSchema,
  /** What was chosen for it, also if it gives less now. Older instances leave it out. */
  chosenRight: linkRightSchema.exactOptional(),
  /** The end of all access. */
  expiresAt: z.iso.datetime(),
  /** From then on the link only allows viewing. `null`: it gives the same right until it ends. */
  viewOnlyFrom: z.iso.datetime().nullable().default(null),
  /** Then it lapses, unless somebody uses it before. `null` as soon as that has happened. */
  unusedUntil: z.iso.datetime().nullable().default(null),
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
  people: z.array(
    z.object({
      person: personRefSchema,
      right: linkRightSchema,
      link: idSchema,
      /** What remains once this link is revoked. Older instances leave it out. */
      withoutLink: rightSchema.default('none'),
    }),
  ),
  /** Highest right and longest validity of new links, as the organization wants it. */
  limits: z.object({
    right: linkRightSchema,
    days: z.int().min(1).max(longestLinkDaysInOldTabs),
    /** The validity as it is, also if old tabs would refuse it. Older instances leave it out. */
    longestDays: z.int().min(1).max(longestLinkDays).exactOptional(),
  }),
});
export type BoardSharing = z.infer<typeof boardSharingSchema>;

/** For new links and for changing one. The server refuses an end that has passed or is too far ahead. */
export const shareLinkCreateSchema = z.strictObject({
  right: linkRightSchema,
  /** How long the link gives this right. */
  expiresAt: z.iso.datetime(),
  /** `view`: whoever has come through the link can still view the board after that. */
  afterwards: z.enum(['none', 'view']).default('none'),
  /** Counts from now. Without it, a new link gets the usual time and an existing one keeps its own. */
  unusedHours: z.int().min(1).max(longestUnusedHours).exactOptional(),
});
export type ShareLinkCreate = z.infer<typeof shareLinkCreateSchema>;
/** The same as somebody asks for it. */
export type ShareLinkWish = z.input<typeof shareLinkCreateSchema>;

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
