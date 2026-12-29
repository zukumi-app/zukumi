// Has to run before any schema is made.
import './zod-setup.ts';

/** What lies on a board, and everything that can be read from it. */
export {
  idSchema,
  languages,
  languageSchema,
  seqSchema,
  upcomingLanguages,
  type Base64,
  type Id,
  type Language,
  type Point,
  type Rect,
  type Seq,
  type Stand,
} from './base.ts';
export {
  connectorEnds,
  movedBy,
  objectRect,
  outerRect,
  turnedRect,
  withPlace,
  type Contact,
  type Lookup,
  type MeasuredHeight,
  type PlaceProps,
} from './geometry/object-geometry.ts';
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
export { captionFieldsOf, captionsOf, type Caption } from './captions.ts';
export { withoutCaption } from './caption-removal.ts';
export {
  baseDefaults,
  entriesOf,
  toCoordinate,
  type BaseProps,
  type KindAbilities,
  type KindDefinition,
  type Ranked,
} from './kinds/definition.ts';
export { type Density } from './kinds/density.ts';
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
export { shapeSize, shapeStrokeWidths, type ShapeProps } from './kinds/shape.ts';
export { stackThickness, type StackProps } from './kinds/stack.ts';
export { textFontSizes, widthWithLetters, type TextProps } from './kinds/text.ts';
export {
  laneOf,
  lanePlaces,
  lanesChange,
  leastLaneLength,
  leastLaneSize,
  withLanesStep,
  type LanePlace,
  type LanesChange,
  type LanesStep,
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
export {
  boardDocumentSchema,
  boardObjectSchema,
  changedObject,
  compareFrames,
  compareLayer,
  completeObject,
  objectSize,
  propsOf,
  type BoardDocument,
  type BoardObject,
  type ChangesOf,
  type BoardState,
  type AnyObjectOf,
  type ObjectOf,
  withSentProps,
} from './objects.ts';
export { orderBetween } from './order.ts';
export { orderRun } from './order-run.ts';
export { previewObjects } from './preview.ts';
export { deleteOperations, targetsFirst } from './references.ts';
export {
  EMPTY_TEXT_STATE,
  emptyTextField,
  listLevels,
  isBlank,
  plainText,
  richTextSchema,
  textDirections,
  type Mark,
  type Paragraph,
  type ParagraphAttrs,
  type RichText,
  type TextDirection,
  type TextField,
  type TextNode,
} from './rich-text.ts';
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
export { applyStyle, styleOf, type Style } from './style.ts';
export { isSameValue } from './values.ts';
export { contentRows, type ContentFacts, type ContentRow } from './content-rows.ts';
export { tableCells } from './table-cells.ts';
export { toCsv, withoutFormulas } from './csv.ts';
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
export { compareInStack, notesInStack } from './stacks.ts';
export { hasName, keysOf, pairsOf, recordOf, without } from './typed-object.ts';

/** How a board changes, and who may change it. */
export {
  acceptedResult,
  applyEntry,
  applyTransaction,
  extendChain,
  type AppliedTransaction,
  type ServerContext,
  type TextMerger,
} from './apply.ts';
export { createdObject, creationLike } from './creation.ts';
export { creationOf } from './creating.ts';
export { convertObject, isConvertible, type ConvertibleKind } from './convert.ts';
export { standaloneCopies, withoutEditingState } from './copies.ts';
export {
  readBoardFile,
  writeBoardFile,
  fitsBoardFile,
  type BoardFile,
  type FileImage,
  type LeftOut,
  type ReadBoardFile,
} from './board-file.ts';
export {
  copyObjects,
  restoreOperations,
  withNewTexts,
  withoutHidden,
  withoutLooseEnds,
  type CopiedObjects,
  type NewText,
} from './copy.ts';
export { readObjects, tolerant, unreadableId, type Unreadable } from './readable.ts';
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
  createHistory,
  reverseOperations,
  type Aside,
  type History,
  type HistoryAction,
  type HistoryStep,
  type TextChange,
  type WritingPhase,
} from './history.ts';
export { acceptsField, newObject, textOf } from './object-changes.ts';
export { isAllowedChange } from './known-names.ts';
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
  type SentOperation,
  type SentTransaction,
  type Transaction,
  type TransactionResult,
  type WritableProps,
} from './operations.ts';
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
  includes as includesRight,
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
  type BoardAction,
  type ControlInput,
  type ExportRight,
  type ModerationInput,
  type PersonRole,
  type Right,
  type Role,
  type TeamRole,
} from './rights.ts';
export { effectiveRight, accessOf, accessSourceSchema, type AccessSource } from './access.ts';
export { clearContents, tiedToFixed, type Clearing } from './clearing.ts';
export { isAssignable, type Assignable } from './assignable.ts';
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
  isInRound,
  personalPadRule,
  roundFrameRule,
  roundRule,
  sheetRule,
  type RoundArea,
} from './rules/round.ts';
export { changesProtected } from './rules/protection.ts';
export { type ObjectEffect, type TransactionRule } from './rules/rule.ts';
export {
  applyServerChange,
  type NewObject,
  type ServerChange,
  type ServerOperation,
} from './server-change.ts';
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
export { lastChangeOf } from './writes.ts';
