import { Readable } from 'node:stream';
import { setTimeout as pause } from 'node:timers/promises';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  demoSignInSchema,
  type DemoPerson,
  type DemoSignIn,
  type SignedIn,
} from '@zukumi/model/service';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sendPicture } from '../media/send-picture.ts';
import { ProblemException } from '../http/problem.ts';
import { isLoopback } from '../http/origin.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { SchemaPipe } from '../http/schema.pipe.ts';
import { IDENTITY_PROVIDER } from '../tokens.ts';
import { demoPortraits } from './demo-portraits.ts';
import type { IdentityProvider } from './identity-provider.ts';
import { ownPathOf } from './return-path.ts';
import { SessionCookie } from './session-cookie.ts';
import { CurrentSession, isFromTabOfAnother, SessionGuard } from './session.guard.ts';
import { Sessions, sessionLifetimeSeconds, type Session } from './sessions.ts';
import type { RateLimiter } from '../http/rate-limiter.ts';
import { Inject } from '../inject.ts';

/** Longer than it takes to find out why, so that the time does not tell whether there is an account. */
const refusalTakesMs = 300;

interface SignInLimits {
  readonly signInsPerAddress: Pick<RateLimiter, 'take'>;
  readonly failedSignInsPerAddress: Pick<RateLimiter, 'take' | 'isExhausted'>;
}

/** The part of an answer that is needed here. */
interface Reply {
  header: (name: string, value: string) => unknown;
}

@Controller('auth')
export class AuthController {
  private readonly provider: IdentityProvider;
  private readonly sessions: Pick<Sessions, 'start' | 'end' | 'endAll' | 'resolve'>;
  private readonly cookie: SessionCookie;
  private readonly limits: SignInLimits;

  constructor(
    @Inject(IDENTITY_PROVIDER) provider: IdentityProvider,
    @Inject(Sessions) sessions: Pick<Sessions, 'start' | 'end' | 'endAll' | 'resolve'>,
    @Inject(SessionCookie) cookie: SessionCookie,
    @Inject(RequestLimits) limits: SignInLimits,
  ) {
    this.provider = provider;
    this.sessions = sessions;
    this.cookie = cookie;
    this.limits = limits;
  }

  @Get('demo')
  listDemoPersons(): { persons: readonly DemoPerson[] } {
    return { persons: this.provider.persons };
  }

  /** Without a session, for choosing somebody. With a sign-in service there is nobody to choose. */
  @Get('demo/:person/picture')
  async showDemoPerson(
    @Param('person') key: string,
    @Headers('if-none-match') knownTag: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const isOffered = this.provider.persons.some((person) => person.key === key);
    const portrait = demoPortraits.find((each) => each.key === key);
    if (!isOffered || portrait === undefined) throw new ProblemException('not_found');
    await sendPicture(reply, knownTag, portrait, () =>
      Promise.resolve(Readable.from([portrait.bytes])),
    );
  }

  @Post('demo')
  @HttpCode(200)
  async signIn(
    @Body(new SchemaPipe(demoSignInSchema)) signIn: DemoSignIn,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<SignedIn> {
    refuseForeignNames(request);
    this.checkLimits(request.ip);
    const refusal = pause(refusalTakesMs, undefined, { ref: false });
    const token = await this.sessions.start(await this.provider.identify(signIn));
    if (token === null) {
      this.limits.failedSignInsPerAddress.take(request.ip);
      await refusal;
      throw new ProblemException('unknown_person');
    }
    await this.endPreviousSession(request);
    reply.header('set-cookie', this.cookie.write(token, sessionLifetimeSeconds));
    return { redirectTo: ownPathOf(signIn.returnTo) };
  }

  @Post('logout')
  @HttpCode(204)
  async signOut(
    @Req() request: Pick<FastifyRequest, 'method' | 'headers'>,
    @Res({ passthrough: true }) reply: Reply,
  ): Promise<void> {
    const token = this.cookie.read(request.headers);
    const session = token === null ? null : await this.sessions.resolve(token);
    if (session !== null && isFromTabOfAnother(request, session)) {
      throw new ProblemException('signed_out');
    }
    await this.endPreviousSession(request);
    reply.header('set-cookie', this.cookie.remove());
  }

  @Post('logout-all')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async signOutEverywhere(
    @CurrentSession() session: Session,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.sessions.endAll(session.person.id);
    reply.header('set-cookie', this.cookie.remove());
  }

  private checkLimits(address: string): void {
    const isAllowed =
      this.limits.signInsPerAddress.take(address) &&
      !this.limits.failedSignInsPerAddress.isExhausted(address);
    if (!isAllowed) throw new ProblemException('rate_limited');
  }

  private async endPreviousSession({ headers }: Pick<FastifyRequest, 'headers'>): Promise<void> {
    const token = this.cookie.read(headers);
    if (token !== null) await this.sessions.end(token);
  }
}

/** Anyone can point the name of an own site to this machine. Without a password, that must not work. */
function refuseForeignNames({ headers: { origin = '' } }: FastifyRequest): void {
  if (!URL.canParse(origin) || !isLoopback(new URL(origin))) {
    throw new ProblemException('foreign_origin');
  }
}
