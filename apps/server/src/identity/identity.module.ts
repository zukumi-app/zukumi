import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { IDENTITY_PROVIDER, PUBLIC_ORIGIN } from '../tokens.ts';
import { Accounts } from './accounts.ts';
import { AuthController } from './auth.controller.ts';
import { DemoIdentityProvider } from './demo-identity.provider.ts';
import { MeController } from './me.controller.ts';
import { PreferencesStore } from './preferences.ts';
import { SessionCookie } from './session-cookie.ts';
import { SessionGuard } from './session.guard.ts';
import { Sessions } from './sessions.ts';

@Module({
  imports: [AuditModule, BusModule],
  controllers: [AuthController, MeController],
  providers: [
    Accounts,
    PreferencesStore,
    SessionGuard,
    Sessions,
    {
      provide: SessionCookie,
      inject: [PUBLIC_ORIGIN],
      useFactory: (origin: URL) => new SessionCookie(origin),
    },
    { provide: IDENTITY_PROVIDER, useClass: DemoIdentityProvider },
  ],
  exports: [SessionCookie, SessionGuard, Sessions],
})
export class IdentityModule {}
