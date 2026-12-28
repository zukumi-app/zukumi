import { once } from 'node:events';
import { connect, createServer, type Server, type Socket } from 'node:net';

/** Stands between the servers and the bus, so that a test can cut the bus off and bring it back. */
export class BreakableLink {
  private readonly sockets = new Set<Socket>();

  readonly url: string;
  private readonly target: URL;
  private server: Server;

  private constructor(url: string, target: URL, server: Server) {
    this.url = url;
    this.target = target;
    this.server = server;

    this.serve();
  }

  static async to(address: string): Promise<BreakableLink> {
    const server = createServer().listen(0, '127.0.0.1');
    await once(server, 'listening');
    const own = server.address();
    if (own === null || typeof own === 'string') throw new Error('No port assigned');
    return new BreakableLink(`redis://127.0.0.1:${String(own.port)}`, new URL(address), server);
  }

  async cut(): Promise<void> {
    this.server.close();
    for (const socket of this.sockets) socket.destroy();
    await once(this.server, 'close');
  }

  async restore(): Promise<void> {
    this.server = createServer().listen(Number(new URL(this.url).port), '127.0.0.1');
    this.serve();
    await once(this.server, 'listening');
  }

  private serve(): void {
    this.server.on('connection', (near) => {
      const far = connect(Number(this.target.port), this.target.hostname);
      for (const [socket, other] of [
        [near, far],
        [far, near],
      ] as const) {
        this.sockets.add(socket);
        socket.pipe(other);
        socket.on('error', () => {
          other.destroy();
        });
        socket.on('close', () => {
          this.sockets.delete(socket);
          other.destroy();
        });
      }
    });
  }
}
