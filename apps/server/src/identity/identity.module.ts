import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DeadlinesModule } from '../deadlines/deadlines.module.ts';
import { IDENTITY_PROVIDER, OIDC, PUBLIC_ORIGIN, SIGN_IN_COOKIE } from '../tokens.ts';
import { Accounts } from './accounts.ts';
import { AuthController } from './auth.controller.ts';
import { BrowserSessions } from './browser-sessions.ts';
import { DemoIdentityProvider } from './demo-identity.provider.ts';
import { FormerLanguage } from './former-language.ts';
import type { IdentityProvider } from './identity-provider.ts';
import { MeController } from './me.controller.ts';
import type { OidcSettings } from './oidc-client.ts';
import { OidcIdentityProvider } from './oidc-identity.provider.ts';
import { OidcController } from './oidc.controller.ts';
import { PreferencesStore } from './preferences.ts';
import { ProviderChecks, providerChecksNeeds } from './provider-checks.ts';
import { ProviderGrants } from './provider-grants.ts';
import { SessionCookie } from './session-cookie.ts';
import { SessionGuard } from './session.guard.ts';
import { Sessions, sessionsNeeds } from './sessions.ts';
import { SettingsSeal } from './settings-seal.ts';
import { SignInAttempts } from './sign-in-attempts.ts';
import { SignInNews } from './sign-in-news.ts';
import { WayToProvider } from './way-to-provider.ts';

@Module({
  imports: [AuditModule, BusModule, DeadlinesModule],
  controllers: [AuthController, OidcController, MeController],
  providers: [
    Accounts,
    BrowserSessions,
    FormerLanguage,
    PreferencesStore,
    ProviderChecks,
    providerChecksNeeds,
    ProviderGrants,
    SessionGuard,
    Sessions,
    sessionsNeeds,
    SettingsSeal,
    SignInAttempts,
    SignInNews,
    WayToProvider,
    {
      provide: SessionCookie,
      inject: [PUBLIC_ORIGIN],
      useFactory: (origin: URL) => new SessionCookie(origin),
    },
    {
      provide: SIGN_IN_COOKIE,
      inject: [PUBLIC_ORIGIN],
      useFactory: (origin: URL) => new SessionCookie(origin, 'sign_in'),
    },
    {
      provide: IDENTITY_PROVIDER,
      inject: [OIDC],
      useFactory: (oidc: OidcSettings | null): IdentityProvider =>
        oidc === null ? new DemoIdentityProvider() : new OidcIdentityProvider(oidc),
    },
  ],
  exports: [SessionCookie, SessionGuard, Sessions, SettingsSeal, SignInNews],
})
export class IdentityModule {}
