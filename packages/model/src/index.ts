import './zod-setup.ts';

export {
  accountPageSchema,
  accountRowSchema,
  auditActionSchema,
  auditEventSchema,
  auditPageSchema,
  auditValueSchema,
  belongingsSchema,
  boardUsageSchema,
  fillLevel,
  handoverSchema,
  deletionOrderSchema,
  orderedDeletionSchema,
  accountsOutsideSchema,
  domainsCheckSchema,
  organizationPatchSchema,
  organizationSchema,
  organizationSettingsSchema,
  organizationUsageSchema,
  recordedActionSchema,
  roleChangeSchema,
  settingNames,
  type AccountRow,
  type AuditAction,
  type AuditEvent,
  type AuditReference,
  type AuditValue,
  type AuditedName,
  type Belongings,
  type BoardUsage,
  type Handover,
  type DeletionOrder,
  type OrderedDeletion,
  type Organization,
  type AccountsOutside,
  type DomainsCheck,
  type EndedRight,
  type LaterAuditAction,
  type OrganizationPatch,
  type OrganizationSettings,
  type OrganizationUsage,
  type RecordedAction,
  type RoleChange,
  type SettingName,
  type Usage,
} from './administration.ts';
export { accountDeletion } from './account-deletion.ts';
export {
  acceptedResult,
  applyEntry,
  applyTransaction,
  extendChain,
  type AppliedTransaction,
  type ServerContext,
  type TextMerger,
} from './apply.ts';
export {
  idSchema,
  languages,
  languageSchema,
  seqSchema,
  type Base64,
  type Id,
  type Language,
  type Point,
  type Rect,
  type Seq,
  type Stand,
} from './base.ts';
export { convertObject, isConvertible, type ConvertibleKind } from './convert.ts';
export {
  connectorEnds,
  movedBy,
  objectRect,
  outerRect,
  turnedRect,
  type Contact,
  type Lookup,
  type MeasuredHeight,
} from './geometry/object-geometry.ts';
export { standaloneCopies, withoutEditingState } from './copies.ts';
export {
  readBoardFile,
  writeBoardFile,
  type BoardFile,
  type FileImage,
  type LeftOut,
  type ReadBoardFile,
} from './board-file.ts';
export {
  boardEventPageSchema,
  boardEventSchema,
  boardHappeningSchema,
  type BoardEvent,
  type BoardHappening,
} from './board-events.ts';
export {
  copyObjects,
  restoreOperations,
  withNewTexts,
  withoutHidden,
  withoutLooseEnds,
  type CopiedObjects,
  type NewText,
} from './copy.ts';
export { createBoardClient, type BoardClient, type DocumentView } from './client/index.ts';
export {
  createHiddenNotes,
  isEmptyDraft,
  type HiddenNotes,
  type HiddenNoteSurroundings,
  type RefusedHiddenNote,
  type WaitingHiddenNote,
} from './client/hidden-notes.ts';
export {
  joinOutcomes,
  type KeptText,
  type Outcome,
  type SettledTransaction,
} from './client/outcome.ts';
export { joinParts, needsDecision, type OwnText, type QueuedTransaction } from './client/queue.ts';
export {
  inkColors,
  markerColors,
  paperColors,
  personColors,
  type InkColor,
  type MarkerColor,
  type PaperColor,
  type PersonColor,
} from './colors.ts';
export { randomGroups, type GroupSplit } from './groups.ts';
export { coats, figureLook, hats, type FigureLook } from './figure-look.ts';
export { foldText } from './fold-text.ts';
export {
  createHistory,
  reverseOperations,
  type Aside,
  type History,
  type HistoryAction,
  type HistoryStep,
  type TextChange,
  type WritingPhase,
} from './history.ts';
export {
  connectionPoints,
  distanceToShape,
  nearestOnShape,
  shapePath,
  shapeVariants,
  sides,
  type PathCommand,
  type ShapeVariant,
  type Side,
} from './geometry/shape-paths.ts';
export {
  cornersOf,
  isInTurnedRect,
  outerRectOf,
  resizedTo,
  snapAngle,
  stepAngle,
  turnPoint,
  type Handle,
  type ResizeLimits,
  type TurnedRect,
} from './geometry/transform.ts';
export {
  authorDisplaySchema,
  boardCopySchema,
  boardCreateSchema,
  boardDatesSchema,
  boardDetailsSchema,
  boardPageSchema,
  boardPatchSchema,
  boardPeopleSchema,
  peopleOnBoardSchema,
  objectInfoSchema,
  boardPreviewSchema,
  boardVisitSchema,
  zoomLimits,
  closedBoardSchema,
  demoPersonsSchema,
  demoSignInSchema,
  foundBoardSchema,
  meSchema,
  personPageSchema,
  personRefSchema,
  signedInSchema,
  storedImageSchema,
  type AuthorDisplay,
  type BoardCopy,
  type BoardCreate,
  type BoardDates,
  type BoardDetails,
  type BoardPatch,
  type BoardPeople,
  type PeopleOnBoard,
  type ObjectInfo,
  type ObjectStamp,
  type BoardPreview,
  type BoardSummary,
  type ClosedBoard,
  type FoundBoard,
  type BoardView,
  type BoardVisit,
  type VisitedView,
  type DemoPerson,
  type DemoSignIn,
  type Me,
  type Page,
  type PersonRef,
  type SignedIn,
  type StoredImage,
} from './http.ts';
export {
  captionDirections,
  captionField,
  captionProperty,
  connectorRoutes,
  connectorTips,
  mostCaptions,
  placeOfCaption,
  reversed,
  type CaptionPlace,
  type ConnectorEnd,
  type ConnectorProps,
} from './kinds/connector.ts';
export { captionFieldsOf, captionsOf, withoutCaption, type Caption } from './captions.ts';
export {
  baseDefaults,
  entriesOf,
  toCoordinate,
  type BaseProps,
  type KindAbilities,
  type KindDefinition,
  type Ranked,
} from './kinds/definition.ts';
export { labelsOf, type CardProps, type CardSlot } from './kinds/card.ts';
export { type FrameProps } from './kinds/frame.ts';
export { type ImageProps } from './kinds/image.ts';
export {
  columnTitleField,
  kanbanColumn,
  leastKanbanColumn,
  kanbanColumnsOf,
  type KanbanColumn,
  type KanbanProps,
} from './kinds/kanban.ts';
export { laneSize, lanesOf, laneTitleRoom, type Lane, type LanesProps } from './kinds/lanes.ts';
export { type LinkCardProps } from './kinds/link-card.ts';
export { mindmapTopic, type MindmapNodeProps } from './kinds/mindmap-node.ts';
export { padThickness, type PadProps } from './kinds/pad.ts';
export { stickerSizes, type StickerProps } from './kinds/sticker.ts';
export { markerWidths, penWidths, type StrokeProps } from './kinds/stroke.ts';
export { countTaken, takingRefusal } from './pads.ts';
export {
  cellField,
  columnsOf,
  rowsOf,
  leastTableCell,
  tableCell,
  tableOf,
  type TableColumn,
  type TableProps,
  type TableRow,
} from './kinds/table.ts';
export {
  kinds,
  objectKinds,
  type CreatableKind,
  type ObjectKind,
  type PropsByKind,
} from './kinds/index.ts';
export {
  changeNoteFormat,
  importedAuthor,
  noteAuthorOf,
  noteScale,
  noteScaleSteps,
  type NoteProps,
} from './kinds/note.ts';
export { figureLabel, type PersonFigureProps } from './kinds/person-figure.ts';
export { shapeStartSize, shapeStrokeWidths, type ShapeProps } from './kinds/shape.ts';
export { stackThickness, type StackProps } from './kinds/stack.ts';
export { textFontSizes, type TextProps } from './kinds/text.ts';
export {
  laneOf,
  lanePlaces,
  lanesChange,
  leastLaneLength,
  leastLaneSize,
  type LanePlace,
  type LanesChange,
} from './lane-content.ts';
export {
  hasPlaceFromOthers,
  holderAt,
  holderFinder,
  holdersOfUnchangeable,
  layerOrder,
  newHolders,
  withContent,
} from './layers.ts';
export { placeGap, placesInRows } from './geometry/room.ts';
export { limits } from './limits.ts';
export {
  planRoom,
  roomDistance,
  roomOperations,
  type RoomInput,
  type RoomPlan,
} from './make-room.ts';
export { linkSchema } from './links.ts';
export { acceptsField, isAllowedChange, newObject, textOf } from './object-changes.ts';
export {
  boardDocumentSchema,
  boardObjectSchema,
  compareLayer,
  completeObject,
  objectSize,
  propsOf,
  type BoardDocument,
  type BoardObject,
  type BoardState,
  type ObjectOf,
} from './objects.ts';
export {
  entrySchema,
  objectIdOf,
  transactionResultSchema,
  transactionSchema,
  type AcceptedResult,
  type CreateOperation,
  type Entry,
  type EntryOperation,
  type HistoryOperation,
  type Operation,
  type Overruled,
  type RejectedResult,
  type RejectReason,
  type Transaction,
  type TransactionResult,
  type WritableProps,
} from './operations.ts';
export { compareNames } from './name-order.ts';
export {
  notificationKinds,
  optionalNotificationKinds,
  type NotificationKind,
} from './notification-kinds.ts';
export { orderBetween } from './order.ts';
export { orderRun } from './order-run.ts';
export {
  completePreferences,
  preferencesPatchSchema,
  preferencesReplySchema,
  preferencesSchema,
  type Preferences,
  type PreferencesPatch,
  type StoredPreferences,
} from './preferences.ts';
export { previewObjects } from './preview.ts';
export { levels, sections, type Level, type Section } from './settings/definition.ts';
export { type KeyChord } from './settings/key-chord.ts';
export { settingKeys, settings, type SettingKey } from './settings/index.ts';
export { deleteOperations } from './references.ts';
export {
  problemCodes,
  problemReportSchema,
  problemSchema,
  type Problem,
  type ProblemCode,
  type ProblemReport,
} from './problem.ts';
export {
  clientMessageSchema,
  presenceSchema,
  presentPersonSchema,
  PROTOCOL_VERSION,
  serverMessageSchema,
  type ByeReason,
  type CatchUpMessage,
  type ClientMessage,
  type EntriesMessage,
  type Presence,
  type PresentPerson,
  type ResultsMessage,
  type ServerMessage,
} from './protocol.ts';
export {
  can,
  effectiveRight,
  includes as includesRight,
  accessOf,
  accessSourceSchema,
  exportRightSchema,
  isGuest,
  mayControl,
  mayExport,
  mayModerate,
  rightSchema,
  roleSchema,
  teamRoleSchema,
  type Access,
  type AccessInput,
  type AccessSource,
  type BoardAction,
  type ControlInput,
  type ExportRight,
  type ModerationInput,
  type PersonRole,
  type Right,
  type Role,
  type TeamRole,
} from './rights.ts';
export {
  EMPTY_TEXT_STATE,
  emptyTextField,
  listLevels,
  isBlank,
  plainText,
  richTextSchema,
  type Mark,
  type Paragraph,
  type ParagraphAttrs,
  type RichText,
  type TextField,
  type TextNode,
} from './rich-text.ts';
export {
  boardReactionsSchema,
  clearedReactionsSchema,
  reactionEmojis,
  reactionEmojiSchema,
  noteReactionSchema,
  noteReactionsSchema,
  reactingPeopleSchema,
  reactionsClearSchema,
  type BoardReactions,
  type ClearedReactions,
  type ReactionEmoji,
  type NoteReaction,
  type NoteReactions,
  type ReactingPeople,
  type ReactionsClear,
} from './reaction.ts';
export { boardReportsSchema, reportSchema, type BoardReports, type Report } from './report.ts';
export { clearContents, tiedToFixed, type Clearing } from './clearing.ts';
export { isAssignable, type Assignable } from './assignable.ts';
export {
  colorOf,
  excerptAround,
  filterChoices,
  matchesOf,
  searchObjects,
  writtenIn,
  type SearchColor,
  type SearchFilter,
  type SearchHit,
  type SearchPlace,
  type SearchQuery,
} from './search.ts';
export { emojiOf, stickerNames, type StickerName } from './stickers.ts';
export { decodeStroke, encodeStroke, type StrokePoint } from './strokes.ts';
export {
  frameFinder,
  lateNoteOperations,
  noteSize,
  revealBeside,
  revealOperations,
  sheetOperations,
  type RevealedNote,
  type RoundChange,
  type SheetRequest,
} from './reveal.ts';
export {
  hiddenNoteDraftSchema,
  incognitoAfterRevealMs,
  lateNoteSchema,
  roundPreviewSchema,
  roundSettingsSchema,
  type HiddenNote,
  type HiddenNoteDraft,
  type HiddenResult,
  type Incognito,
  type LateNote,
  type RoundInfo,
  type RoundPreview,
  type RoundSettings,
} from './round.ts';
export {
  isInRound,
  personalPadRule,
  roundFrameRule,
  roundRule,
  sheetRule,
  type RoundArea,
} from './rules/round.ts';
export { applyStyle, styleOf, type Style } from './style.ts';
export { changesProtected } from './rules/protection.ts';
export { type ObjectEffect, type TransactionRule } from './rules/rule.ts';
export {
  applyServerChange,
  type NewObject,
  type ServerChange,
  type ServerOperation,
} from './server-change.ts';
export {
  boardSharingSchema,
  createdLinkSchema,
  guestJoinSchema,
  guestNameCharacters,
  invitationRequestSchema,
  invitationSchema,
  joinedSchema,
  linkRightSchema,
  longestShareLinkMs,
  shareLinkCreateSchema,
  type BoardSharing,
  type CreatedLink,
  type GuestJoin,
  type Invitation,
  type InvitationRequest,
  type Joined,
  type LinkRight,
  type ShareLink,
  type ShareLinkCreate,
} from './sharing.ts';
export {
  boardCommentsSchema,
  commentCreateSchema,
  commentLength,
  commentPatchSchema,
  mentionedIn,
  notificationPageSchema,
  notificationsReadSchema,
  readMarkSchema,
  resolvedChangeSchema,
  threadCreateSchema,
  threadSchema,
  unreadSchema,
  type BoardComments,
  type Comment,
  type CommentBody,
  type CommentCreate,
  type CommentPatch,
  type Notification,
  type NotificationPage,
  type NotificationsRead,
  type ReadMark,
  type ResolvedChange,
  type Thread,
  type ThreadAnchor,
  type ThreadCreate,
  type Unread,
} from './talk.ts';
export {
  besideContent,
  insertedTemplateSchema,
  outerArea,
  placeBeside,
  templateKeys,
  templateKeySchema,
  templateListSchema,
  withoutProtection,
  type InsertedTemplate,
  type Template,
  type TemplateKey,
  type TemplateList,
} from './template.ts';
export {
  ownTemplatePageSchema,
  ownTemplateSchema,
  templateAudienceSchema,
  templateSaveSchema,
  type OwnTemplate,
  type TemplateAudience,
  type TemplateSave,
} from './own-template.ts';
export {
  changeTime,
  countdownMs,
  longestRoundMs,
  endingIn,
  phaseOf,
  restOf,
  type Phase,
  type RoundTimes,
  type TimeBox,
  type TimeChange,
} from './time-box.ts';
export {
  boardEraseSchema,
  trashedBoardSchema,
  trashPageSchema,
  type BoardErase,
  type TrashedBoard,
} from './trash.ts';
export {
  boardVersionSchema,
  deletedEraseSchema,
  deletedPageSchema,
  deletedStepSchema,
  restoredVersionSchema,
  versionContentsSchema,
  versionCreateSchema,
  versionNameSchema,
  versionPageSchema,
  type BoardVersion,
  type DeletedErase,
  type DeletedPage,
  type DeletedStep,
  type RestoredVersion,
  type VersionContents,
  type VersionCreate,
  type VersionKind,
  type VersionName,
} from './versions.ts';
export {
  isVotable,
  ownVotesSchema,
  voteChoiceSchema,
  voteInfoSchema,
  voteStartSchema,
  type OwnVotes,
  type VoteChoice,
  type VoteInfo,
  type VoteResult,
  type VoteRules,
  type VoteStart,
} from './vote.ts';
export { isSameValue } from './values.ts';
export { isVeiled } from './veil.ts';
export {
  picturesIn,
  releaseContents,
  veiledSince,
  withheldListSchema,
  withholdContents,
  withholdObject,
  type DetachedReference,
  type Withheld,
  type WithheldContents,
  type WithheldList,
  type Withholding,
} from './withheld.ts';
export {
  agendaSchema,
  facilitatorsChangeSchema,
  moderatorChangeSchema,
  nextStepSchema,
  presenterNoteSchema,
  summonsSchema,
  timeChangeRequestSchema,
  timerStartSchema,
  toolNameSchema,
  workshopPatchSchema,
  workshopStateSchema,
  type Agenda,
  type AgendaStep,
  type FacilitatorsChange,
  type ModerationMode,
  type ModeratorChange,
  type NextStep,
  type PresenterNote,
  type Summons,
  type TimeChangeRequest,
  type TimerStart,
  type ToolName,
  type WorkshopPatch,
  type WorkshopState,
} from './workshop.ts';
export { contentRows, type ContentFacts, type ContentRow } from './content-rows.ts';
export { tableCells } from './table-cells.ts';
export { toCsv, withoutFormulas } from './csv.ts';
export {
  accessAnswerSchema,
  accessChangeSchema,
  accessInvitationSchema,
  accessListSchema,
  accessReasonSchema,
  accessRequestCreateSchema,
  accessRequestsSchema,
  invitedPersonSchema,
  memberDefaultChangeSchema,
  placeChangeSchema,
  placeChoiceSchema,
  placePreviewSchema,
  placeSchema,
  projectAccessSchema,
  projectChangeSchema,
  projectSchema,
  projectsSchema,
  reasonGivenSchema,
  teamCreateSchema,
  teamLeavingSchema,
  teamMemberChangeSchema,
  teamMembersSchema,
  teamPatchSchema,
  teamSchema,
  teamSigns,
  teamSignSchema,
  teamsSchema,
  type AccessAnswer,
  type AccessChange,
  type AccessInvitation,
  type AccessList,
  type AccessReason,
  type AccessRequestCreate,
  type AccessRequests,
  type InvitedPerson,
  type MemberDefaultChange,
  type Place,
  type PlaceChange,
  type PlaceChoice,
  type PlacePreview,
  type Project,
  type ProjectAccess,
  type ProjectChange,
  type ReasonGiven,
  type Team,
  type TeamCreate,
  type TeamLeaving,
  type TeamMemberChange,
  type TeamMembers,
  type TeamPatch,
  type TeamSign,
} from './workspace.ts';
export { labelNamesOf, uniqueLabels } from './label-names.ts';
export {
  arrangeInColumns,
  offeredSortKeys,
  dealEvenly,
  type ColumnTitle,
  type Shuffle,
  type SortColumn,
  type SortFacts,
  type SortKey,
} from './sorting.ts';
export { lastChangeOf } from './writes.ts';
export {
  searchResultsSchema,
  searchTextSchema,
  shortestContentSearch,
  type SearchResultHit,
  type SearchResults,
} from './search-results.ts';
export { compareInStack, notesInStack } from './stacks.ts';
