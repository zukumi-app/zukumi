/** Everything the watch can report. */
export const findingCodes = [
  'server_down',
  'too_few_servers',
  'page_unreachable',
  'certificate_expires',
  'disk_low',
  'disk_full',
  'backup_failed',
  'backup_overdue',
  'deletions_not_saved',
  'many_errors',
  'provider_silent',
  'provider_refuses',
  'bus_down',
  'deletion_stalled',
  'mail_stalled',
  'update_unfinished',
] as const;
export type FindingCode = (typeof findingCodes)[number];

/** Something is wrong. Names machines, numbers and times, never people or contents. */
export interface Finding {
  readonly code: FindingCode;
  readonly detail: string;
}

interface About {
  readonly text: string;
  /** For so long it may be nothing but a restart. */
  readonly patienceMs: number;
}

const minuteMs = 60_000;

export const aboutFindings: Readonly<Record<FindingCode, About>> = {
  server_down: { text: 'No server answers. Nobody can work', patienceMs: 2 * minuteMs },
  too_few_servers: { text: 'A server is missing or not ready', patienceMs: 10 * minuteMs },
  page_unreachable: { text: 'The page cannot be opened', patienceMs: 3 * minuteMs },
  certificate_expires: { text: 'The certificate was not renewed', patienceMs: 0 },
  disk_low: { text: 'Little space is left on a disk', patienceMs: 0 },
  disk_full: { text: 'A disk is nearly full. Changes can soon no longer be saved', patienceMs: 0 },
  backup_failed: { text: 'The last backup has failed', patienceMs: 0 },
  backup_overdue: { text: 'There is no backup from the last hours', patienceMs: 60 * minuteMs },
  deletions_not_saved: {
    text: 'Deletions are not saved. A recovery would bring back what is deleted now',
    patienceMs: 10 * minuteMs,
  },
  many_errors: { text: 'Many requests fail', patienceMs: 0 },
  // The servers ask again after five minutes.
  provider_silent: {
    text: 'The sign-in service does not answer. Nobody new can sign in',
    patienceMs: 10 * minuteMs,
  },
  // It does not mend itself, so nobody should wait with this.
  provider_refuses: {
    text: 'The sign-in service does not accept Zukumi. Nobody new can sign in, and everybody else only stays until their session ends',
    patienceMs: 0,
  },
  bus_down: {
    text: 'The servers do not hear of each other. Work goes on slowly',
    patienceMs: 5 * minuteMs,
  },
  deletion_stalled: { text: 'Something should be deleted and is still there', patienceMs: 0 },
  mail_stalled: { text: 'E-mails are waiting. The mail server may not take any', patienceMs: 0 },
  update_unfinished: {
    text: 'An update has not ended. After 30 days, nobody can go back any more',
    patienceMs: 10 * minuteMs,
  },
};
