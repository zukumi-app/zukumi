/** What tests put into a page, so that it can tell them something. */
declare global {
  var hear: (text: string) => void;
  var reportViolation: (text: string) => void;
  var keepCopied: (text?: string) => Promise<void>;
  var keepCopy: (text: string) => Promise<void>;
  var tellSize: () => void;
  var seenDirections: (string | null)[];
  var places: Record<string, number[]>;
  var moved: Record<string, number[]>;
}

export {};
