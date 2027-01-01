import { setDefaultCACertificates } from 'node:tls';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { MailConfiguration } from '../../src/config.ts';
import {
  newCertificate,
  openCounterpart,
  type Counterpart,
} from '../../src/mail/smtp-counterpart.fixture.ts';
import type { Client } from './client.ts';
import { accountOf, startServer, type Person, type TestServer } from './server.ts';

type Command = 'AUTH' | 'RCPT' | 'content';

interface ReceivedMail {
  readonly id: string;
  readonly to: string;
  readonly text: string;
}

/** A mail server whose answers a test can change at any time. */
export interface Post {
  readonly configuration: MailConfiguration;
  /** `null` stays silent. */
  readonly answers: Map<Command, string | null>;
  /** Answers those that wait because of the silence. */
  release: () => void;
  /** How often this command has arrived. */
  count: (command: string) => number;
  mails: () => ReceivedMail[];
  close: () => Promise<void>;
}

export async function openPost(): Promise<Post> {
  const certificate = newCertificate('localhost');
  setDefaultCACertificates([certificate.cert]);
  const answers = new Map<Command, string | null>([
    ['AUTH', '235 welcome'],
    ['RCPT', '250 ok'],
    ['content', '250 queued'],
  ]);
  const open: (() => void)[] = [];
  const reactions = Object.fromEntries(
    [...answers.keys()].map((command) => [
      command,
      (socket: { write: (text: string) => unknown }) => {
        const reply = (): void => {
          socket.write(`${answers.get(command) ?? ''}\r\n`);
        };
        if (answers.get(command) === null) open.push(reply);
        else reply();
      },
    ]),
  );
  const counterpart = await openCounterpart(certificate, true, reactions);
  const { port, heard } = counterpart;
  const access = { host: 'localhost', port, isSecureAtOnce: true };
  return {
    configuration: {
      server: { ...access, user: 'zukumi', password: 'for mail' },
      from: 'zukumi@board.example.org',
    },
    answers,
    release: () => {
      for (const reply of open.splice(0)) reply();
    },
    count: (command) => heard.filter((line) => line.startsWith(`secure ${command}`)).length,
    mails: () => mailsIn(counterpart),
    close: () => counterpart.close(),
  };
}

function mailsIn({ heard }: Counterpart): ReceivedMail[] {
  const lines = heard.map((line) => line.replace('secure ', ''));
  const starts = lines.flatMap((line, index) => (line === 'DATA' ? [index + 1] : []));
  return starts.map((start) => {
    const mail = lines.slice(start, lines.indexOf('.', start));
    const field = (name: string) => mail.find((line) => line.startsWith(`${name}: `)) ?? '';
    const encoded = mail.slice(mail.indexOf('') + 1).join('');
    return {
      id: field('Message-ID'),
      to: field('To'),
      text: Buffer.from(encoded, 'base64').toString('utf8'),
    };
  });
}

/** With people whose addresses the sign-in service has just confirmed. */
export async function startWithMail(
  mail: MailConfiguration,
  databaseUrl?: string,
): Promise<TestServer> {
  const server = await startServer({ mail, ...(databaseUrl !== undefined && { databaseUrl }) });
  await server.database
    .updateTable('account')
    .set({ email_confirmed_at: new Date(server.now()) })
    .execute();
  return server;
}

/** For the server and for the mails, whose times come from the database. */
export async function letPass(server: TestServer, milliseconds: number): Promise<void> {
  server.advanceTime(milliseconds);
  await sql`
    update outgoing_mail set
      created_at = created_at - ${milliseconds} * interval '1 millisecond',
      next_attempt_at = next_attempt_at - ${milliseconds} * interval '1 millisecond'
  `.execute(server.database);
  await sql`update sent_mail set sent_at = sent_at - ${milliseconds} * interval '1 millisecond'`.execute(
    server.database,
  );
}

export async function invite(client: Client, board: Id, person: Person): Promise<void> {
  const { status } = await client.request('POST', `/api/boards/${board}/invitations`, {
    body: { person: accountOf(person), right: 'view' },
  });
  if (status !== 200) throw new Error(`Inviting failed with ${String(status)}`);
}
