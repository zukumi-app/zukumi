import { setTimeout as pause } from 'node:timers/promises';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { demoSignInSchema, type DemoPerson, type DemoSignIn, type SignedIn } from '@zukumi/model';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ProblemException } from '../http/problem.ts';
import { isLoopback } from '../http/origin.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { SchemaPipe } from '../http/schema.pipe.ts';
import { IDENTITY_PROVIDER } from '../tokens.ts';
import { demoPersons } from './demo-persons.ts';
import type { IdentityProvider } from './identity-provider.ts';
import { ownPathOf } from './return-path.ts';
import { SessionCookie } from './session-cookie.ts';
import { CurrentSession, isFromTabOfAnother, SessionGuard } from './session.guard.ts';
import { Sessions, sessionLifetimeSeconds, type Session } from './sessions.ts';

/** Longer than it takes to find out why, so that the time does not tell whether there is an account. */
const refusalTakesMs = 300;

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(IDENTITY_PROVIDER) private readonly provider: IdentityProvider,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(SessionCookie) private readonly cookie: SessionCookie,
    @Inject(RequestLimits) private readonly limits: RequestLimits,
  ) {}

  @Get('demo')
  listDemoPersons(): { persons: readonly DemoPerson[] } {
    return { persons: demoPersons };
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
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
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

  /**
   * Pictures of boards must not stay in the browser for whoever uses it next. With a large cache, some
   * browsers hold this answer back for seconds, so nothing else may depend on it.
   */
  @Post('forget-pictures')
  @HttpCode(204)
  @Header('clear-site-data', '"cache"')
  forgetPictures(): void {
    // The header says it all.
  }

  private checkLimits(address: string): void {
    const isAllowed =
      this.limits.signInsPerAddress.take(address) &&
      !this.limits.failedSignInsPerAddress.isExhausted(address);
    if (!isAllowed) throw new ProblemException('rate_limited');
  }

  private async endPreviousSession({ headers }: FastifyRequest): Promise<void> {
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
