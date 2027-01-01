export type MailStep =
  'connect' | 'greet' | 'encrypt' | 'sign_in' | 'sender' | 'recipient' | 'content';

const aboutTheMail: ReadonlySet<MailStep> = new Set(['recipient', 'content']);

/**
 * Names the step and the code of the mail server, never its words: they often contain the address.
 * Without an answer, the reason is the code of the connection, such as `ECONNREFUSED`.
 */
export class MailError extends Error {
  readonly step: MailStep;
  readonly code: number | null;
  readonly reason: string | null;

  constructor(step: MailStep, code: number | null = null, reason: string | null = null) {
    super(`The mail server did not go on at "${step}" (${String(code ?? reason ?? 'no answer')})`);
    this.name = 'MailError';
    this.step = step;
    this.code = code;
    this.reason = reason;
  }

  /** Whether every other mail would fail as well. */
  get isAboutServer(): boolean {
    return !aboutTheMail.has(this.step);
  }

  /** Whether another attempt is useless. A refused sign-in or sender is a matter of the settings, not of the mail. */
  get isFinal(): boolean {
    return this.code !== null && this.code >= 500 && !this.isAboutServer;
  }
}
