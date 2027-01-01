const kibibyte = 1024;
const minute = 60 * 1000;
const day = 24 * 60 * minute;

/**
 * Work for all texts of a transaction together, in look-ups of single items. A text needs about ten per
 * item. Conflicts cost up to 300 ns each, so this stays below 50 ms.
 */
const textSteps = 60 * 1_000;

/**
 * Names of properties, texts and changes a transaction may go through again. Pasting into 200 cells of
 * the largest table needs about two million.
 */
const repeatedNames = 3_000_000;

/** Limits both sides know. The security documentation explains them. */
export const limits = {
  objectsPerBoard: 20_000,
  operationsPerTransaction: 5_000,
  transactionsPerMessage: 500,
  messageBytes: kibibyte * kibibyte,
  textUpdateBytes: 64 * kibibyte,
  textStateBytes: 256 * kibibyte,
  textUpdatesPerTransaction: 200,
  textSteps,
  repeatedNames,
  /** Objects an entry may contain as a whole more than once, for example deleted and restored ones. */
  repeatedBytes: 16 * kibibyte * kibibyte,
  /** Where the browser stops accepting input. */
  textCharactersWhileWriting: 10_000,
  /** What the server accepts at most, with room for merged changes. */
  textCharacters: 12_000,
  orderCharacters: 64,
  /** Groups within groups. */
  groupLevels: 8,
  /** Holders within holders. */
  holderLevels: 100,
  boardNameCharacters: 120,
  /** People without an account who may be on one board at the same time. */
  guestsPerBoard: 100,
  alternativeCharacters: 1_000,
  labelCharacters: 40,
  assigneesPerObject: 10,
  /** Greatest number a pad can have stored as its limit. */
  notesPerPad: 50,
  linkTitleCharacters: 200,
  /** Entries of a collection including removed ones, which are needed to bring them back. */
  collectionEntries: 1_000,
  teamNameCharacters: 60,
  /** Side of the square logo of a team, three times as large as it is ever shown. */
  teamLogoEdge: 128,
  /** Side of the square picture of a person. */
  personPictureEdge: 128,
  projectNameCharacters: 60,
  teamsPerOrganization: 500,
  membersPerTeam: 500,
  /** The list of a team comes without pages. */
  projectsPerTeam: 200,
  /** Moved together, or put into the trash. */
  boardsAtOnce: 50,
  organizationNameCharacters: 60,
  allowedDomains: 100,
  imageBytes: 15 * kibibyte * kibibyte,
  /** Longest side of a stored image. */
  imageEdge: 4_096,
  /** Larger images are refused before the browser makes them smaller. */
  imagePixels: 50_000_000,
  mediaMegabytesPerBoard: 500,
  /** Objects one person's presence names, both as selection and while moving. */
  presenceObjects: 500,
  recentShapes: 5,
  ownShortcuts: 100,
  toolsInToolbar: 30,
  ownToolsets: 12,
  toolsetNameCharacters: 40,
  itemsPerPage: 100,
  /** Text around a match in the search across boards. */
  excerptCharacters: 140,
  commentCharacters: 4_000,
  /** Pieces of text and mentions in one comment. */
  commentParts: 200,
  commentsPerThread: 200,
  threadsPerBoard: 1_000,
  /** All of them come in one answer. A short comment counts like one of 200 characters. */
  commentCharactersPerBoard: 2_000_000,
  notificationsPerPage: 50,
  previewObjects: 200,
  historySteps: 200,
  hiddenNotesPerPerson: 200,
  /** Notes whose reactions are cleared in one step. The body of the request has to hold them. */
  clearedNotes: 1_500,
  briefCharacters: 140,
  shortestTimerMs: minute / 6,
  longestTimerMs: 180 * minute,
  agendaSteps: 50,
  /** Everybody named in the order of turns or as facilitator. */
  namedPeople: 200,
  presenterNoteCharacters: 4_000,
  voteQuestionCharacters: 140,
  votesPerPerson: 20,
  longestVoteMs: 14 * day,
  /** Of a board as a file, with its images. */
  boardFileBytes: 50 * kibibyte * kibibyte,
  versionNameCharacters: 120,
  templateNameCharacters: 80,
  /** Per person, team and organization. */
  templatesPerAudience: 100,
  templatesPerPage: 20,
  namedVersions: 100,
  /** Per board without a name, counted apart for those the server makes by itself. */
  automaticVersions: 100,
  /** Time between two versions the server makes by itself. */
  automaticVersionMs: 10 * minute,
  /** How long the server recognises a repeated transaction. */
  entryRetentionMs: 7 * day,
  /** How long after the reveal something from a round is still taken as a part of it. */
  lateFromRoundMs: day,
} as const;
