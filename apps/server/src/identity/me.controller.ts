import { Body, Controller, Get, Headers, Patch, Query, UseGuards } from '@nestjs/common';
import {
  preferencesPatchSchema,
  type Me,
  type Page,
  type PersonRef,
  type Preferences,
  type PreferencesPatch,
} from '@zukumi/model/service';
import { cursorSchema } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { SchemaPipe } from '../http/schema.pipe.ts';
import type { MailConfiguration } from '../config.ts';
import { MAIL } from '../tokens.ts';
import { Accounts } from './accounts.ts';
import { FormerLanguage } from './former-language.ts';
import { PreferencesStore } from './preferences.ts';
import { CurrentSession, SessionGuard } from './session.guard.ts';
import type { Session } from './sessions.ts';
import { Inject } from '../inject.ts';

@Controller('api')
@UseGuards(SessionGuard)
export class MeController {
  private readonly preferences: PreferencesStore;
  private readonly accounts: Accounts;
  private readonly formerLanguage: FormerLanguage;
  private readonly sendsMail: boolean;

  constructor(
    @Inject(PreferencesStore) preferences: PreferencesStore,
    @Inject(Accounts) accounts: Accounts,
    @Inject(FormerLanguage) formerLanguage: FormerLanguage,
    @Inject(MAIL) mail: MailConfiguration | null,
  ) {
    this.preferences = preferences;
    this.accounts = accounts;
    this.formerLanguage = formerLanguage;
    this.sendsMail = mail !== null;
  }

  @Get('me')
  async me(
    @CurrentSession() session: Session,
    @Headers('cookie') cookies: string | undefined,
  ): Promise<Me> {
    const { person, role, board, expiresAt } = session;
    // Before the preferences are read, so that the page never starts in another language.
    if (session.awaitsLanguage) await this.formerLanguage.keep(session, cookies);
    const [preferences, organization, picture, rules] = await Promise.all([
      this.preferences.of(session),
      role === 'link_guest' ? null : this.accounts.organization(session.organization),
      role === 'link_guest' ? null : this.accounts.pictureOf(person.id),
      this.accounts.rulesOf(session.organization),
    ]);
    const sessionExpiresAt = expiresAt.toISOString();
    return {
      ...{ person, picture, role, board, sessionExpiresAt },
      ...{ organization, ...rules, sendsMail: this.sendsMail, preferences },
    };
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
