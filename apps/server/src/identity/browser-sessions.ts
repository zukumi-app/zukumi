import type { IncomingHttpHeaders } from 'node:http';
import { Injectable } from '@nestjs/common';
import { Inject } from '../inject.ts';
import type { ExternalIdentity } from './identity-provider.ts';
import { SessionCookie } from './session-cookie.ts';
import { Sessions, sessionLifetimeSeconds } from './sessions.ts';
import { SignInNews } from './sign-in-news.ts';

/** Sessions as the browser holds them. */
@Injectable()
export class BrowserSessions {
  private readonly sessions: Pick<Sessions, 'start' | 'end'>;
  private readonly cookie: SessionCookie;
  private readonly news: SignInNews;

  constructor(
    @Inject(Sessions) sessions: Pick<Sessions, 'start' | 'end'>,
    @Inject(SessionCookie) cookie: SessionCookie,
    @Inject(SignInNews) news: SignInNews,
  ) {
    this.sessions = sessions;
    this.cookie = cookie;
    this.news = news;
  }

  /** Returns the cookie of a new session in place of the one before, or `null` if nobody may sign in. */
  async replace(
    headers: IncomingHttpHeaders,
    identity: ExternalIdentity | null,
  ): Promise<string | null> {
    const token = await this.sessions.start(identity);
    if (token === null || identity === null) return null;
    this.news.tell(identity);
    const previous = this.cookie.read(headers);
    if (previous !== null) await this.sessions.end(previous);
    return this.cookie.write(token, sessionLifetimeSeconds);
  }
}
