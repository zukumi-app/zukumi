import { Controller, Get, Req, Res } from '@nestjs/common';
import type { SignInProblem } from '@zukumi/model/service';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { RequestLimits } from '../http/request-limits.ts';
import { Inject } from '../inject.ts';
import { BrowserSessions } from './browser-sessions.ts';
import { ownPathOf } from './return-path.ts';
import { newChecks, SignInAttempts } from './sign-in-attempts.ts';
import { WayToProvider } from './way-to-provider.ts';

const signInPage = '/sign-in';

type SignInLimits = Pick<RequestLimits, 'signInsPerAddress' | 'failedSignInsPerAddress'>;

/**
 * The way to the provider and back. The browser follows links here, so every answer leads to a page,
 * also when something goes wrong.
 */
@Controller('auth/oidc')
export class OidcController {
  private readonly way: WayToProvider;
  private readonly attempts: SignInAttempts;
  private readonly sessions: BrowserSessions;
  private readonly limits: SignInLimits;

  constructor(
    @Inject(WayToProvider) way: WayToProvider,
    @Inject(SignInAttempts) attempts: SignInAttempts,
    @Inject(BrowserSessions) sessions: BrowserSessions,
    @Inject(RequestLimits) limits: SignInLimits,
  ) {
    this.way = way;
    this.attempts = attempts;
    this.sessions = sessions;
    this.limits = limits;
  }

  @Get('start')
  async start(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    this.way.requireProvider();
    void reply.redirect(await this.wayOut(request, reply), 302);
  }

  @Get('callback')
  async finish(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    this.way.requireProvider();
    void reply.redirect(await this.wayBack(request, reply), 302);
  }

  /** Ends the session at the provider. The one of the server has ended before. */
  @Get('leave')
  async leave(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    this.way.requireProvider();
    if (!this.limits.signInsPerAddress.take(request.ip)) {
      void reply.redirect(signInAgain('rate_limited'), 302);
      return;
    }
    void reply.redirect((await this.way.toSignOut(signInPage)) ?? signInAgain('unavailable'), 302);
  }

  private async wayOut(request: FastifyRequest, reply: FastifyReply): Promise<string> {
    const returnTo = ownPathOf(queryOf(request).get('returnTo') ?? undefined);
    if (!this.mayTry(request)) return signInAgain('rate_limited', returnTo);
    const checks = newChecks();
    const target = await this.way.toSignIn(checks);
    if (target === null) return signInAgain('unavailable', returnTo);
    reply.header('set-cookie', await this.attempts.keep(request.headers, { checks, returnTo }));
    return target;
  }

  private async wayBack(request: FastifyRequest, reply: FastifyReply): Promise<string> {
    if (!this.mayTry(request)) return signInAgain('rate_limited');
    const query = queryOf(request);
    // Without a match, the answer belongs to another browser or has been used already.
    const attempt = await this.attempts.take(request.headers, query.get('state'));
    // Nobody can guess a sign-in here, and a page left open must not lock out a whole house.
    if (attempt === null) return signInAgain('expired');
    const { checks, returnTo } = attempt;
    // The person has turned back, or the provider refuses them. Nobody has tried to get in here.
    if (query.has('error')) return signInAgain('failed', returnTo);

    const identity = await this.way.identify(query, checks);
    const cookie = await this.sessions.replace(request.headers, identity);
    if (cookie === null) {
      return this.failed(request, identity === null ? 'failed' : 'not_admitted', returnTo);
    }
    reply.header('set-cookie', cookie);
    return returnTo;
  }

  private mayTry({ ip }: FastifyRequest): boolean {
    const { signInsPerAddress, failedSignInsPerAddress } = this.limits;
    return signInsPerAddress.take(ip) && !failedSignInsPerAddress.isExhausted(ip);
  }

  /** Counts together with the failures of every other way to sign in. */
  private failed({ ip }: FastifyRequest, problem: SignInProblem, returnTo?: string): string {
    this.limits.failedSignInsPerAddress.take(ip);
    return signInAgain(problem, returnTo);
  }
}

/** Only the query counts, so any address completes the path. */
function queryOf({ url }: FastifyRequest): URLSearchParams {
  return new URL(url, 'http://localhost').searchParams;
}

function signInAgain(problem: SignInProblem, returnTo = '/'): string {
  const query = new URLSearchParams({ problem });
  if (returnTo !== '/') query.set('returnTo', returnTo);
  return `${signInPage}?${query.toString()}`;
}
