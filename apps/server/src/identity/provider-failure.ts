/** Why the provider has said nothing about a person. */
export type FailureReason =
  /** It cannot be reached, is overloaded or has a failure of its own. */
  | 'away'
  /** It does not accept the server, for example because of a wrong secret. */
  | 'misconfigured';

/** Says nothing against the person. Every other error means that an answer cannot be trusted. */
export class ProviderFailure extends Error {
  override readonly name = 'ProviderFailure';
  readonly reason: FailureReason;

  constructor(reason: FailureReason, cause?: unknown) {
    super(`The identity provider is ${reason}`, { cause });
    this.reason = reason;
  }
}
