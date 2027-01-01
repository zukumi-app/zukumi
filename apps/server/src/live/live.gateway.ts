import { randomUUID } from 'node:crypto';
import { Server, STATUS_CODES, type IncomingMessage, type IncomingHttpHeaders } from 'node:http';
import type { Duplex } from 'node:stream';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { can, idSchema, type Id, type Right } from '@zukumi/model';
import { BoardAccess } from '../access/board-access.ts';
import { PresentPeople } from '../bus/present-people.ts';
import { Documents } from '../document/documents.ts';
import { Readiness } from '../health/readiness.ts';
import { isOwnHost, isSameOrigin } from '../http/origin.ts';
import { windowSeconds } from '../http/rate-limiter.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { SessionCookie } from '../identity/session-cookie.ts';
import { Sessions, type Session } from '../identity/sessions.ts';
import { describeError } from '../log.ts';
import { PUBLIC_ORIGIN } from '../tokens.ts';
import { LiveBoards } from './live-boards.ts';
import { createSocketServer } from './socket-server.ts';
import { needsOf } from '../needs.ts';

const livePath = /^\/api\/boards\/([^/?]+)\/live(?:\?|$)/;

interface LiveGatewayNeeds {
  readonly adapterHost: HttpAdapterHost;
  readonly access: BoardAccess;
  readonly boards: LiveBoards;
  readonly documents: Documents;
  readonly presentPeople: PresentPeople;
  readonly readiness: Readiness;
  readonly requestLimits: RequestLimits;
  readonly cookie: SessionCookie;
  readonly sessions: Sessions;
  readonly publicOrigin: URL;
}
export const liveGatewayNeeds = needsOf<LiveGatewayNeeds>('LiveGateway', {
  adapterHost: HttpAdapterHost,
  access: BoardAccess,
  boards: LiveBoards,
  documents: Documents,
  presentPeople: PresentPeople,
  readiness: Readiness,
  requestLimits: RequestLimits,
  cookie: SessionCookie,
  sessions: Sessions,
  publicOrigin: PUBLIC_ORIGIN,
});

/** Opens connections. Everything is checked while it is still an ordinary request. */
@Injectable()
export class LiveGateway implements OnApplicationBootstrap {
  private readonly logger = new Logger(LiveGateway.name);
  private readonly sockets = createSocketServer();

  private readonly adapterHost: HttpAdapterHost;
  private readonly access: BoardAccess;
  private readonly boards: LiveBoards;
  private readonly documents: Documents;
  private readonly presentPeople: PresentPeople;
  private readonly readiness: Readiness;
  private readonly requestLimits: RequestLimits;
  private readonly cookie: SessionCookie;
  private readonly sessions: Sessions;
  private readonly publicOrigin: URL;

  constructor(
    @liveGatewayNeeds.injected
    {
      adapterHost,
      access,
      boards,
      documents,
      presentPeople,
      readiness,
      requestLimits,
      cookie,
      sessions,
      publicOrigin,
    }: LiveGatewayNeeds,
  ) {
    this.adapterHost = adapterHost;
    this.access = access;
    this.boards = boards;
    this.documents = documents;
    this.presentPeople = presentPeople;
    this.readiness = readiness;
    this.requestLimits = requestLimits;
    this.cookie = cookie;
    this.sessions = sessions;
    this.publicOrigin = publicOrigin;
  }

  onApplicationBootstrap(): void {
    const server: unknown = this.adapterHost.httpAdapter.getHttpServer();
    if (!(server instanceof Server)) throw new Error('Connections need a server for HTTP');
    server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      // Without a listener, a lost connection would end the process.
      socket.on('error', () => {
        socket.destroy();
      });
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
    const numbers = (await this.documents.numbersOf([board])).get(board);
    if (numbers === undefined) {
      refuse(socket, 404, requestId);
      return;
    }
    const isGuest = session.role === 'link_guest';
    const guests = isGuest ? await this.presentPeople.guestsOn(board) : new Set<Id>();
    const hasPlace = !isGuest || (await this.presentPeople.hasPlaceFor(board, session.person.id));
    this.sockets.handleUpgrade(request, socket, head, (connection) => {
      const admitted = { session, right, numbers, reportedGuests: guests, hasPlace };
      this.boards.connect(board, connection, admitted);
    });
  }

  private async sessionOf(headers: IncomingHttpHeaders): Promise<Session | null> {
    const token = this.cookie.read(headers);
    return token === null ? null : this.sessions.resolve(token);
  }

  /** Returns a status code if the connection must not be opened. */
  private async admit({
    headers,
    url = '',
  }: IncomingMessage): Promise<{ board: Id; session: Session; right: Right } | number> {
    if (!this.readiness.isAccepting) return 503;
    if (!isOwnHost(headers, this.publicOrigin) || !isSameOrigin(headers)) return 403;
    const session = await this.sessionOf(headers);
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
