import type { SignInChecks } from './oidc-client.ts';

/** The browser has come back from the provider. */
export class ProviderAnswer {
  readonly callback: URL;
  readonly checks: SignInChecks;

  constructor(callback: URL, checks: SignInChecks) {
    this.callback = callback;
    this.checks = checks;
  }
}
