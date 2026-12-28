export interface Asked {
  readonly method: string;
  readonly path: string;
  readonly status: number | null;
  /** Until the browser has handed over the whole answer. */
  readonly browserMs: number;
  /** Of these, before anything was sent. */
  readonly queuedMs: number;
  /** When the answer was complete, counted from the click. */
  readonly endedMs: number;
  /** Leads to the entry in the log of the server. */
  readonly id: string | null;
}

export interface Step {
  readonly way: string;
  readonly round: number;
  readonly firstMs: number | null;
  /** Nothing if it was not done in time. */
  readonly doneMs: number | null;
  readonly blockMs: number;
  readonly asked: readonly Asked[];
}
