import { Body, Controller, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  guestJoinSchema,
  invitationRequestSchema,
  type GuestJoin,
  type Invitation,
  type InvitationRequest,
  type Joined,
} from '@zukumi/model';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { SchemaPipe } from '../http/schema.pipe.ts';
import { forgetPictures, SessionCookie } from '../identity/session-cookie.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import { Sessions, type Session } from '../identity/sessions.ts';
import { Invitations } from './invitations.ts';

/** The secret of a link arrives in the body only. Addresses end up in logs and histories. */
@Controller('api')
export class InvitationsController {
  constructor(
    @Inject(Invitations) private readonly invitations: Invitations,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(SessionCookie) private readonly cookie: SessionCookie,
    @Inject(RequestLimits) private readonly limits: RequestLimits,
  ) {}

  @Post('invitations')
  @HttpCode(200)
  async look(
    @Body(new SchemaPipe(invitationRequestSchema)) { token }: InvitationRequest,
    @Req() request: FastifyRequest,
  ): Promise<Invitation> {
    this.countVisit(request);
    return this.invitations.look(token, await this.sessionOf(request));
  }

  @Post('invitations/accept')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async accept(
    @CurrentSession() session: Session,
    @Body(new SchemaPipe(invitationRequestSchema)) { token }: InvitationRequest,
  ): Promise<Joined> {
    return { board: await this.invitations.accept(token, session) };
  }

  /** Like every other sign-in, joining ends the previous session of the browser. */
  @Post('guest')
  @HttpCode(200)
  async join(
    @Body(new SchemaPipe(guestJoinSchema)) wish: GuestJoin,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<Joined> {
    this.countVisit(request);
    const { board, session } = await this.invitations.join(wish, await this.sessionOf(request));
    if (session !== null) {
      const previous = this.cookie.read(request.headers);
      if (previous !== null) await this.sessions.end(previous);
      // Also without a session before, because an expired one leaves no trace.
      const cookie = this.cookie.write(session.token, session.lifetimeSeconds);
      reply.headers({ 'set-cookie': cookie, ...forgetPictures });
    }
    return { board };
  }

  private countVisit({ ip }: FastifyRequest): void {
    if (!this.limits.signInsPerAddress.take(ip)) throw new ProblemException('rate_limited');
  }

  private async sessionOf({ headers }: FastifyRequest): Promise<Session | null> {
    const token = this.cookie.read(headers);
    return token === null ? null : this.sessions.resolve(token);
  }
}
