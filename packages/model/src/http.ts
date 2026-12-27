import { z } from 'zod';
import { idSchema, languageSchema, lineSchema } from './base.ts';
import { shownPlaceSchema } from './kinds/definition.ts';
import { personColors } from './colors.ts';
import { limits } from './limits.ts';
import { boardObjectSchema } from './objects.ts';
import { personRefSchema, type PersonRef } from './person-ref.ts';
import { preferencesReplySchema } from './preferences.ts';
import { exportRightSchema, personRoleSchema, rightSchema } from './rights.ts';
import { placeChoiceSchema, placeSchema } from './workspace.ts';

export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item).max(limits.itemsPerPage),
    /** Opaque cursor, `null` on the last page. */
    next: z.string().nullable(),
  });

export interface Page<T> {
  items: T[];
  next: string | null;
}

export { personRefSchema, type PersonRef };

export const personPageSchema = pageSchema(personRefSchema);

// Sign-in

export const demoPersonSchema = z.object({
  /** The account the person signs in with. */
  id: idSchema,
  key: z.string(),
  name: z.string(),
  color: z.enum(personColors),
  persona: z.enum(['owner', 'admin', 'member', 'guest', 'viewer']),
});
export type DemoPerson = z.infer<typeof demoPersonSchema>;

export const demoPersonsSchema = z.object({ persons: z.array(demoPersonSchema) });

export const demoSignInSchema = z.strictObject({
  person: z.string().min(1).max(100),
  returnTo: z.string().max(2_000).exactOptional(),
});
export type DemoSignIn = z.infer<typeof demoSignInSchema>;

export const signedInSchema = z.object({ redirectTo: z.string() });
export type SignedIn = z.infer<typeof signedInSchema>;

// Own account

export const meSchema = z.object({
  person: personRefSchema,
  role: personRoleSchema,
  /** The only board of a guest without an account, `null` for everybody else. */
  board: idSchema.nullable(),
  sessionExpiresAt: z.iso.datetime(),
  /** `null` for guests without an account, who belong to none. */
  organization: z
    .object({ name: z.string(), defaultLanguage: languageSchema })
    .nullable()
    // An instance that is still older does not name it.
    .default(null),
  preferences: preferencesReplySchema,
});
export type Me = z.infer<typeof meSchema>;

// Boards

const boardNameSchema = lineSchema(limits.boardNameCharacters).min(1);

const boardBasics = { name: boardNameSchema, language: languageSchema };

export const boardCreateSchema = z.strictObject({
  ...boardBasics,
  /** Without one, the board is personal. */
  place: placeChoiceSchema.exactOptional(),
});
export type BoardCreate = z.infer<typeof boardCreateSchema>;

/** What the copy contains besides the objects. */
export const boardCopySchema = z.strictObject({
  name: boardNameSchema,
  withVoteResults: z.boolean(),
  /** Copies what the board was then. Without one, what it is now. */
  version: idSchema.exactOptional(),
});
export type BoardCopy = z.infer<typeof boardCopySchema>;

/** When the authors of notes are shown. */
export const authorDisplaySchema = z.enum(['never', 'on_hover', 'always']);
export type AuthorDisplay = z.infer<typeof authorDisplaySchema>;

export const boardSummarySchema = z.object({
  id: idSchema,
  name: z.string(),
  place: placeSchema,
  /** What the reader of the list may do. */
  right: rightSchema,
  /** As with the details of the board. */
  isVisit: z.boolean(),
  exportRight: exportRightSchema,
  isFavorite: z.boolean(),
  visitedAt: z.iso.datetime().nullable(),
  /** When it goes to the trash unless somebody opens it. Missing as long as it is in use. */
  discardAt: z.iso.datetime().optional(),
  /** How many others can open a personal board right now. Missing for boards of teams and for guests. */
  sharedWith: z.int().nonnegative().optional(),
  /** Nobody has ever put anything on it. */
  isUntouched: z.boolean(),
  present: z.array(personRefSchema),
});
export type BoardSummary = z.infer<typeof boardSummarySchema>;

export const boardPageSchema = pageSchema(boardSummarySchema);

/** CSS pixels per board unit. */
export const zoomLimits = { min: 0.02, max: 32 } as const;

/** Anything out of reach becomes the closest view there is, also for views saved long ago. */
export const boardViewSchema = z.strictObject({
  center: shownPlaceSchema,
  zoom: z
    .number()
    .positive()
    .transform((zoom) => Math.min(zoomLimits.max, Math.max(zoomLimits.min, zoom))),
});
export type BoardView = z.infer<typeof boardViewSchema>;

export const boardPatchSchema = z
  .strictObject({
    ...boardBasics,
    authorDisplay: authorDisplaySchema,
    exportRight: exportRightSchema,
    allowsAssigning: z.boolean(),
    recordsChanges: z.boolean(),
    /** Where the board opens for people who have not been there yet. `null` removes it. */
    startView: boardViewSchema.nullable(),
  })
  .exactPartial();
export type BoardPatch = z.infer<typeof boardPatchSchema>;

/** No screen is larger, and nothing but a number of pixels is worth keeping. */
const canvasSideSchema = z.int().min(1).max(20_000);

/** What a person has seen, with the canvas it was seen on, because the next device may be another. */
export const visitedViewSchema = boardViewSchema.extend({
  size: z.strictObject({ width: canvasSideSchema, height: canvasSideSchema }).exactOptional(),
});
export type VisitedView = z.infer<typeof visitedViewSchema>;

export const boardVisitSchema = z.strictObject({ view: visitedViewSchema });
export type BoardVisit = z.infer<typeof boardVisitSchema>;

export const boardDetailsSchema = z.object({
  id: idSchema,
  name: z.string(),
  language: languageSchema,
  place: placeSchema,
  right: rightSchema,
  needsReason: z.literal(false),
  /** The administration has given one. Nothing of the board may be taken along. */
  isVisit: z.boolean(),
  /** Older servers do not say. */
  isFavorite: z.boolean().default(false),
  version: z.int(),
  /** Where the person was last. */
  view: visitedViewSchema.nullable(),
  startView: boardViewSchema.nullable(),
  authorDisplay: authorDisplaySchema,
  exportRight: exportRightSchema,
  /** Whether objects can be assigned to people. Older servers do not say, there it is always possible. */
  allowsAssigning: z.boolean().default(true),
  /** Whether it keeps who has created and last changed an object. Older servers never do. */
  recordsChanges: z.boolean().default(false),
});
export type BoardDetails = z.infer<typeof boardDetailsSchema>;

/** Who has done something to an object, and when. */
const objectStampSchema = z.object({
  /** To the minute. */
  at: z.iso.datetime(),
  /** `null` for guests, and where the board names nobody. */
  by: personRefSchema.nullable(),
  isGuest: z.boolean(),
});
export type ObjectStamp = z.infer<typeof objectStampSchema>;

/** `null` for what nobody has kept: before it was turned on, and for everything from Incognito. */
export const objectInfoSchema = z.object({
  /** Then nobody here has created it. Older servers do not say so. */
  isFromTemplate: z.boolean().default(false),
  created: objectStampSchema.nullable(),
  changed: objectStampSchema.nullable(),
});
export type ObjectInfo = z.infer<typeof objectInfoSchema>;

/** Only days in UTC. Nothing more exact than what people see, and never who it was. */
export const boardDatesSchema = z.object({
  /** `null` for boards from before this was kept. */
  createdOn: z.iso.date().nullable(),
  /** `null` as long as nobody has put anything on the board. */
  changedOn: z.iso.date().nullable(),
});
export type BoardDates = z.infer<typeof boardDatesSchema>;

/** All the administration learns about a board of a team before it gives a reason. */
export const closedBoardSchema = z.object({
  id: idSchema,
  name: z.string(),
  place: placeSchema,
  right: z.literal('none'),
  needsReason: z.literal(true),
});
export type ClosedBoard = z.infer<typeof closedBoardSchema>;

export const foundBoardSchema = z.discriminatedUnion('needsReason', [
  boardDetailsSchema,
  closedBoardSchema,
]);
export type FoundBoard = z.infer<typeof foundBoardSchema>;

/** Everybody who has written on the board, to name the authors. */
export const boardPeopleSchema = z.object({ people: z.array(personRefSchema) });
export type BoardPeople = z.infer<typeof boardPeopleSchema>;

export const peopleOnBoardSchema = boardPeopleSchema.extend({
  /** Those of them who have access right now, so that a card can be given to them. */
  assignable: z.array(idSchema),
});
export type PeopleOnBoard = z.infer<typeof peopleOnBoardSchema>;

export const storedImageSchema = z.object({
  id: idSchema,
  width: z.int().positive(),
  height: z.int().positive(),
});
export type StoredImage = z.infer<typeof storedImageSchema>;

export const boardPreviewSchema = z.object({
  objects: z.array(boardObjectSchema).max(limits.previewObjects),
});
export type BoardPreview = z.infer<typeof boardPreviewSchema>;
