import { randomUUID } from 'node:crypto';
import { STATUS_CODES, type IncomingMessage, type Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { can, idSchema, limits, type Id, type Right } from '@zukumi/model';
import { WebSocketServer } from 'ws';
import { BoardAccess } from '../access/board-access.ts';
import { PresentPeople } from '../bus/present-people.ts';
import { Readiness } from '../health/readiness.ts';
import { isOwnHost, isSameOrigin } from '../http/origin.ts';
import { windowSeconds } from '../http/rate-limiter.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { SessionCookie } from '../identity/session-cookie.ts';
import { Sessions, type Session } from '../identity/sessions.ts';
import { describeError } from '../log.ts';
import { PUBLIC_ORIGIN } from '../tokens.ts';
import { LiveBoards } from './live-boards.ts';

const livePath = /^\/api\/boards\/([^/?]+)\/live(?:\?|$)/;

/** Opens connections. Everything is checked while it is still an ordinary request. */
@Injectable()
export class LiveGateway implements OnApplicationBootstrap {
  private readonly logger = new Logger(LiveGateway.name);
  private readonly sockets = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    maxPayload: limits.messageBytes,
  });

  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    @Inject(BoardAccess) private readonly access: BoardAccess,
    @Inject(LiveBoards) private readonly boards: LiveBoards,
    @Inject(PresentPeople) private readonly presentPeople: PresentPeople,
    @Inject(Readiness) private readonly readiness: Readiness,
    @Inject(RequestLimits) private readonly requestLimits: RequestLimits,
    @Inject(SessionCookie) private readonly cookie: SessionCookie,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(PUBLIC_ORIGIN) private readonly publicOrigin: URL,
  ) {}

  onApplicationBootstrap(): void {
    const server = this.adapterHost.httpAdapter.getHttpServer() as Server;
    server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      // Without a listener, a lost connection would end the process.
      socket.on('error', () => socket.destroy());
      const requestId = randomUUID();
      this.open(request, requestId, socket, head).catch((error: unknown) => {
        this.logger.error('opening a connection failed', { requestId, ...describeError(error) });
        refuse(socket, 500, requestId);
      });
    });
  }

  private async open(
    request: IncomingMessage,
    requestId: string,
    socket: Duplex,
    head: Buffer,
  ): Promise<void> {
    const admission = await this.admit(request);
    if (typeof admission === 'number') {
      refuse(socket, admission, requestId);
      return;
    }
    const { board, session, right } = admission;
    const isGuest = session.role === 'link_guest';
    const guests = isGuest ? await this.presentPeople.guestsOn(board) : new Set<Id>();
    this.sockets.handleUpgrade(request, socket, head, (connection) => {
      this.boards.connect(board, connection, session, right, guests);
    });
  }

  /** Returns a status code if the connection must not be opened. */
  private async admit({
    headers,
    url = '',
  }: IncomingMessage): Promise<{ board: Id; session: Session; right: Right } | number> {
    if (!this.readiness.isAccepting) return 503;
    if (!isOwnHost(headers, this.publicOrigin) || !isSameOrigin(headers)) return 403;
    const token = this.cookie.read(headers);
    const session = token === null ? null : await this.sessions.resolve(token);
    if (session === null) return 401;
    if (!this.requestLimits.perPerson.take(session.person.id)) return 429;

    const board = idSchema.safeParse(livePath.exec(url)?.[1]);
    if (!board.success) return 404;
    const right = await this.access.rightFor(board.data, session.person.id);
    return can(right, 'view') ? { board: board.data, session, right } : 404;
  }
}

function refuse(socket: Duplex, status: number, requestId: string): void {
  const lines = [
    `HTTP/1.1 ${String(status)} ${STATUS_CODES[status] ?? ''}`,
    'Connection: close',
    'Content-Length: 0',
    `X-Request-Id: ${requestId}`,
    ...(status === 429 ? [`Retry-After: ${String(windowSeconds)}`] : []),
  ];
  socket.end(`${lines.join('\r\n')}\r\n\r\n`);
}
