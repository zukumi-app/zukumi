import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, isIP, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TLSSocket } from 'node:tls';

export interface Certificate {
  readonly key: string;
  readonly cert: string;
}

/** Made for each run, because no private key may be in the repository. */
export function newCertificate(host: string): Certificate {
  const folder = mkdtempSync(join(tmpdir(), 'zukumi-mail-'));
  try {
    const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
    const kind = ['-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${host}`];
    const names = ['-addext', `subjectAltName=${isIP(host) === 0 ? 'DNS' : 'IP'}:${host}`];
    execFileSync('openssl', ['req', ...kind, ...names, '-keyout', key, '-out', cert], {
      stdio: 'ignore',
    });
    return { key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') };
  } finally {
    rmSync(folder, { recursive: true });
  }
}

export type Reaction = string | null | ((socket: Socket) => void);

export interface Counterpart {
  readonly port: number;
  /** Every line that arrived, with `plain` or `secure` in front. */
  readonly heard: readonly string[];
  close: () => Promise<void>;
}

const usual: Readonly<Record<string, Reaction>> = {
  greeting: '220 mail.example.org ready',
  EHLO: '250-mail.example.org\r\n250-SIZE 1000000\r\n250-STARTTLS\r\n250 AUTH PLAIN LOGIN',
  STARTTLS: '220 go ahead',
  AUTH: '235 welcome',
  MAIL: '250 ok',
  RCPT: '250 ok',
  DATA: '354 go ahead',
  content: '250 queued',
  QUIT: '221 bye',
};

/** A mail server that behaves as told. `null` stays silent. */
export async function openCounterpart(
  certificate: Certificate,
  isSecureAtOnce: boolean,
  reactions: Readonly<Record<string, Reaction>> = {},
): Promise<Counterpart> {
  const heard: string[] = [];
  const sockets = new Set<Socket>();
  const answers = { ...usual, ...reactions };

  const react = (socket: Socket, name: string): void => {
    const reaction = answers[name] ?? null;
    if (typeof reaction === 'function') reaction(socket);
    else if (reaction !== null) socket.write(`${reaction}\r\n`);
  };

  const talk = (socket: Socket, kind: 'plain' | 'secure'): void => {
    let isContent = false;
    readLines(socket, (line) => {
      heard.push(`${kind} ${line}`);
      if (isContent && line !== '.') return 'go_on';
      const name = isContent ? 'content' : (line.split(' ')[0] ?? '');
      isContent = name === 'DATA';
      // The second and third step of LOGIN come without a command.
      react(socket, name in answers ? name : 'AUTH');
      if (name !== 'STARTTLS') return 'go_on';
      talk(new TLSSocket(socket, { isServer: true, ...certificate }), 'secure');
      return 'stop';
    });
  };

  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    const used = isSecureAtOnce
      ? new TLSSocket(socket, { isServer: true, ...certificate })
      : socket;
    talk(used, isSecureAtOnce ? 'secure' : 'plain');
    react(used, 'greeting');
  });
  const close = (): Promise<void> => {
    for (const socket of sockets) socket.destroy();
    return new Promise((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  };
  return { port: await listen(server), heard, close };
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No port to listen on');
  return address.port;
}

/** Tells about each whole line and goes silent as soon as that says so. */
function readLines(socket: Socket, tell: (line: string) => 'go_on' | 'stop'): void {
  let received = '';
  const read = (chunk: Buffer): void => {
    received += chunk.toString('latin1');
    for (let end = received.indexOf('\r\n'); end !== -1; end = received.indexOf('\r\n')) {
      const line = received.slice(0, end);
      received = received.slice(end + 2);
      if (tell(line) === 'stop') {
        socket.off('data', read);
        return;
      }
    }
  };
  socket.on('error', () => undefined);
  socket.on('data', read);
}
