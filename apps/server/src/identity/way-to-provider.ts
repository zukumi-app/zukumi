import { Injectable, Logger } from '@nestjs/common';
import { ProblemException } from '../http/problem.ts';
import { Inject } from '../inject.ts';
import { describeError } from '../log.ts';
import { IDENTITY_PROVIDER, OIDC, PUBLIC_ORIGIN } from '../tokens.ts';
import type { ExternalIdentity, IdentityProvider } from './identity-provider.ts';
import { callbackPath, type OidcSettings, type SignInChecks } from './oidc-client.ts';
import { ProviderAnswer } from './provider-answer.ts';

/** Addresses at the provider and what its answers prove. Does not exist where people pick a demo person. */
@Injectable()
export class WayToProvider {
  private readonly logger = new Logger('SignIn');

  private readonly settings: OidcSettings | null;
  private readonly provider: IdentityProvider;
  private readonly origin: URL;

  constructor(
    @Inject(OIDC) settings: OidcSettings | null,
    @Inject(IDENTITY_PROVIDER) provider: IdentityProvider,
    @Inject(PUBLIC_ORIGIN) origin: URL,
  ) {
    this.settings = settings;
    this.provider = provider;
    this.origin = origin;
  }

  requireProvider(): void {
    if (this.settings === null) throw new ProblemException('not_found');
  }

  /** `null` if the provider does not answer. */
  toSignIn(checks: SignInChecks): Promise<string | null> {
    return this.ask(async ({ client }) => (await client.authorizationUrl(checks)).href);
  }

  /** Leads to the given page at once if the provider does not offer it. */
  toSignOut(page: string): Promise<string | null> {
    return this.ask(
      async ({ client }) => (await client.endSessionUrl(new URL(page, this.origin)))?.href ?? page,
    );
  }

  /** An answer that cannot be trusted counts like one that proves nothing. */
  async identify(query: URLSearchParams, checks: SignInChecks): Promise<ExternalIdentity | null> {
    const callback = new URL(callbackPath, this.origin);
    callback.search = query.toString();
    try {
      return await this.provider.identify(new ProviderAnswer(callback, checks));
    } catch (error) {
      this.logger.warn('sign-in refused', describeError(error));
      return null;
    }
  }

  private async ask(question: (settings: OidcSettings) => Promise<string>): Promise<string | null> {
    if (this.settings === null) throw new ProblemException('not_found');
    try {
      return await question(this.settings);
    } catch (error) {
      this.logger.error('identity provider not available', describeError(error));
      return null;
    }
  }
}
