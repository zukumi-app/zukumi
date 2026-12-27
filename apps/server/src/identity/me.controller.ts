import { Body, Controller, Get, Inject, Patch, Query, UseGuards } from '@nestjs/common';
import {
  preferencesPatchSchema,
  type Me,
  type Page,
  type PersonRef,
  type Preferences,
  type PreferencesPatch,
} from '@zukumi/model';
import { cursorSchema } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { SchemaPipe } from '../http/schema.pipe.ts';
import { Accounts } from './accounts.ts';
import { PreferencesStore } from './preferences.ts';
import { CurrentSession, SessionGuard } from './session.guard.ts';
import type { Session } from './sessions.ts';

@Controller('api')
@UseGuards(SessionGuard)
export class MeController {
  constructor(
    @Inject(PreferencesStore) private readonly preferences: PreferencesStore,
    @Inject(Accounts) private readonly accounts: Accounts,
  ) {}

  @Get('me')
  async me(@CurrentSession() session: Session): Promise<Me> {
    const { person, role, board, expiresAt } = session;
    const [preferences, organization] = await Promise.all([
      this.preferences.of(session),
      role === 'link_guest' ? null : this.accounts.organization(session.organization),
    ]);
    const sessionExpiresAt = expiresAt.toISOString();
    return { person, role, board, sessionExpiresAt, organization, preferences };
  }

  @Patch('me/preferences')
  changePreferences(
    @CurrentSession() session: Session,
    @Body(new SchemaPipe(preferencesPatchSchema)) patch: PreferencesPatch,
  ): Promise<Preferences> {
    return this.preferences.change(session, patch);
  }

  /** People a board can be shared with. Guests never see who else belongs to the organization. */
  @Get('accounts')
  listAccounts(
    @CurrentSession() { organization, role }: Session,
    @Query('cursor', new SchemaPipe(cursorSchema)) cursor: string | undefined,
  ): Promise<Page<PersonRef>> {
    if (role === 'guest') throw new ProblemException('forbidden');
    return this.accounts.list(organization, cursor);
  }
}
