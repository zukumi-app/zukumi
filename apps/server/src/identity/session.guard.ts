import {
  createParamDecorator,
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { isOpenToLinkGuests } from './link-guest-routes.ts';
import { SessionCookie } from './session-cookie.ts';
import { Sessions, type Session } from './sessions.ts';
import type { RateLimiter } from '../http/rate-limiter.ts';
import { Inject } from '../inject.ts';

const sessionOfRequest = new WeakMap<FastifyRequest, Session>();

interface PersonLimits {
  readonly perPerson: Pick<RateLimiter, 'take'>;
  readonly peoplePicturesPerPerson: Pick<RateLimiter, 'take'>;
}

const pictureOfPerson = '/api/accounts/:account/picture/:picture';
/** Tells a tab who is signed in by now, so it answers whoever asks. */
const whoIsSignedIn = '/api/me';

/** Lets only people with a session through and counts their requests. */
@Injectable()
export class SessionGuard implements CanActivate {
  private readonly cookie: Pick<SessionCookie, 'read'>;
  private readonly sessions: Pick<Sessions, 'resolve'>;
  private readonly limits: PersonLimits;

  constructor(
    @Inject(SessionCookie) cookie: Pick<SessionCookie, 'read'>,
    @Inject(Sessions) sessions: Pick<Sessions, 'resolve'>,
    @Inject(RequestLimits) limits: PersonLimits,
  ) {
    this.cookie = cookie;
    this.sessions = sessions;
    this.limits = limits;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const token = this.cookie.read(request.headers);
    const session = token === null ? null : await this.sessions.resolve(token);
    const { method, routeOptions } = request;
    const mayBeAnother = routeOptions.url === whoIsSignedIn;
    if (session === null || (!mayBeAnother && isFromTabOfAnother(request, session))) {
      throw new ProblemException('signed_out');
    }
    const { perPerson, peoplePicturesPerPerson } = this.limits;
    const limit = routeOptions.url === pictureOfPerson ? peoplePicturesPerPerson : perPerson;
    if (!limit.take(session.person.id)) throw new ProblemException('rate_limited');
    if (session.role === 'link_guest' && !isOpenToLinkGuests(method, routeOptions.url ?? '')) {
      throw new ProblemException('forbidden');
    }
    sessionOfRequest.set(request, session);
    return true;
  }
}

/**
 * Somebody else has signed in since the tab was loaded. What it changes would count as theirs, and what
 * it reads would show their data to the person before.
 */
export function isFromTabOfAnother(
  { headers }: Pick<FastifyRequest, 'headers'>,
  { person }: Session,
): boolean {
  const sender = headers['x-zukumi-person'];
  return sender !== undefined && sender !== person.id;
}

/** Session of a request that has passed the guard. */
export function sessionOf(context: ExecutionContext): Session {
  const session = sessionOfRequest.get(context.switchToHttp().getRequest<FastifyRequest>());
  if (session === undefined) throw new Error('The route is not protected by the session guard');
  return session;
}

export const CurrentSession = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  sessionOf(context),
);
