import { isIP, type Socket } from 'node:net';
import { connect as connectSecurely, type TLSSocket } from 'node:tls';
import { MailError, type MailStep } from './mail-error.ts';

/** More than any answer needs. A server that says more is not one to go on with. */
const longestAnswer = 16_384;
const mostLines = 100;

export interface Answer {
  readonly code: number;
  readonly lines: readonly string[];
}

/**
 * Commands and answers, strictly in turn. What the server says is foreign: only codes and offers are
 * read, and no error passes its words on.
 */
export class SmtpConversation {
  #socket: Socket;
  #received = '';
  #isOver = false;
  #reason: string | null = null;
  #isSecure = false;
  #wake: () => void = () => undefined;

  constructor(socket: Socket) {
    this.#socket = socket;
    this.#listen();
  }

  /** Waits for the answer and expects one of these codes. Nothing may follow it before the next command. */
  async expect(step: MailStep, ...codes: readonly number[]): Promise<Answer> {
    const answer = await this.#answer(step);
    if (!codes.includes(answer.code)) throw new MailError(step, answer.code);
    return answer;
  }

  ask(step: MailStep, command: string, ...codes: readonly number[]): Promise<Answer> {
    this.#socket.write(`${command}\r\n`);
    return this.expect(step, ...codes);
  }

  /** Goes on encrypted, and only if the certificate belongs to the host. */
  async encrypt(connect: (socket: Socket) => TLSSocket): Promise<void> {
    for (const event of ['data', 'close']) this.#socket.removeAllListeners(event);
    this.#socket = connect(this.#socket);
    this.#listen();
    this.#socket.once('secureConnect', () => {
      this.#isSecure = true;
      this.#wake();
    });
    while (!this.#isSecure) await this.#news('encrypt');
  }

  /** The mail is already accepted, so nobody waits for the answer. */
  async leave(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.#socket.once('close', () => {
        resolve();
      });
      this.#socket.end('QUIT\r\n', () => {
        resolve();
      });
    });
  }

  /** Whoever waits for an answer learns that none will come. */
  stop(): void {
    this.#socket.destroy();
  }

  #listen(): void {
    this.#socket.on('data', (chunk: Buffer) => {
      this.#received += chunk.toString('latin1');
      if (this.#received.length > longestAnswer) this.stop();
      this.#wake();
    });
    // The end follows each error. Only the code is kept, as the text could contain what the server has said.
    this.#socket.on('error', ({ code }: NodeJS.ErrnoException) => {
      this.#reason = code ?? null;
    });
    this.#socket.on('close', () => {
      this.#isOver = true;
      this.#wake();
    });
  }

  async #answer(step: MailStep): Promise<Answer> {
    const lines: string[] = [];
    let known: string | null = null;
    for (;;) {
      const end = this.#received.indexOf('\r\n');
      if (end === -1) {
        await this.#news(step);
        continue;
      }
      const line = this.#received.slice(0, end);
      this.#received = this.#received.slice(end + 2);
      const { code, mark, text } = partsOf(line, known);
      if (code === null || lines.length === mostLines) throw new MailError(step);
      known = code;
      lines.push(text);
      if (mark === '-') continue;
      // Somebody on the line could have slipped it in before the encryption.
      if (this.#received !== '') throw new MailError(step);
      return { code: Number(code), lines };
    }
  }

  async #news(step: MailStep): Promise<void> {
    if (this.#isOver) throw new MailError(step, null, this.#reason);
    await new Promise<void>((resolve) => {
      this.#wake = resolve;
    });
  }
}

/** Every line of an answer has the same code. Otherwise nobody knows which one counts. */
function partsOf(line: string, known: string | null) {
  const [, code = null, mark, text = ''] = /^(\d{3})(?:([ -])(.*))?$/.exec(line) ?? [];
  return { code: known === null || code === known ? code : null, mark, text };
}

/** Certificates are always checked, also if the environment switches that off for everything else. */
export function secureConnection(
  host: string,
  to: { port: number } | { socket: Socket },
): TLSSocket {
  // The name asked for must not be an address. The certificate is checked against the host all the same.
  const name = isIP(host) === 0 ? { servername: host } : {};
  return connectSecurely({ ...to, ...name, host, rejectUnauthorized: true });
}
