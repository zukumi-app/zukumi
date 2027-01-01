import { Body, Controller, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  guestJoinSchema,
  invitationRequestSchema,
  type GuestJoin,
  type Invitation,
  type InvitationRequest,
  type Joined,
} from '@zukumi/model/service';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { SchemaPipe } from '../http/schema.pipe.ts';
import { SessionCookie } from '../identity/session-cookie.ts';
import { CurrentSession, SessionGuard } from '../identity/session.guard.ts';
import { Sessions, type Session } from '../identity/sessions.ts';
import { Invitations } from './invitations.ts';
import { Inject } from '../inject.ts';

/** The secret of a link arrives in the body only. Addresses end up in logs and histories. */
@Controller('api')
export class InvitationsController {
  private readonly invitations: Invitations;
  private readonly sessions: Sessions;
  private readonly cookie: SessionCookie;
  private readonly limits: RequestLimits;

  constructor(
    @Inject(Invitations) invitations: Invitations,
    @Inject(Sessions) sessions: Sessions,
    @Inject(SessionCookie) cookie: SessionCookie,
    @Inject(RequestLimits) limits: RequestLimits,
  ) {
    this.invitations = invitations;
    this.sessions = sessions;
    this.cookie = cookie;
    this.limits = limits;
  }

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

  /** Ends the session of a guest of another link. Whoever is signed in accepts the invitation instead. */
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
      reply.header('set-cookie', this.cookie.write(session.token, session.lifetimeSeconds));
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
