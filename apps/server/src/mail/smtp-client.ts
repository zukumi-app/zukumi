import { connect } from 'node:net';
import { MailError } from './mail-error.ts';
import { domainOf, encodeMail, isMailAddress, type Mail } from './message.ts';
import { secureConnection, SmtpConversation } from './smtp-conversation.ts';

const longestTalkMs = 30_000;
/** A server may check the content before it answers. Whoever stops waiting too early sends the mail twice. */
const longestCheckMs = 4 * 60_000;
export const longestSendMs = longestTalkMs + longestCheckMs;

export interface MailServer {
  readonly host: string;
  readonly port: number;
  /** Encrypted from the first byte. Otherwise the server has to offer STARTTLS. */
  readonly isSecureAtOnce: boolean;
  readonly user: string;
  readonly password: string;
}

/** Hands one mail over to the server. Name, password and content only leave encrypted. */
export async function sendMail(server: MailServer, mail: Mail, signal: AbortSignal): Promise<void> {
  if (!isMailAddress(mail.from) || !isMailAddress(mail.to)) {
    throw new TypeError('A mail needs one valid address on each side');
  }
  if (signal.aborted) throw new MailError('connect');
  const { host, port, isSecureAtOnce } = server;
  const conversation = new SmtpConversation(
    isSecureAtOnce ? secureConnection(host, { port }) : connect({ host, port }),
  );
  const stop = (): void => {
    conversation.stop();
  };
  signal.addEventListener('abort', stop);
  let limit = setTimeout(stop, longestTalkMs);
  try {
    await conversation.expect('connect', 220);
    await signIn(conversation, server, domainOf(mail.from));
    await conversation.ask('sender', `MAIL FROM:<${mail.from}>`, 250);
    await conversation.ask('recipient', `RCPT TO:<${mail.to}>`, 250, 251);
    await conversation.ask('content', 'DATA', 354);
    clearTimeout(limit);
    limit = setTimeout(stop, longestCheckMs);
    await conversation.ask('content', `${encodeMail(mail)}.`, 250);
    await conversation.leave();
  } finally {
    clearTimeout(limit);
    signal.removeEventListener('abort', stop);
    conversation.stop();
  }
}

async function signIn(
  conversation: SmtpConversation,
  { host, isSecureAtOnce, user, password }: MailServer,
  name: string,
): Promise<void> {
  const greet = async (): Promise<readonly string[]> => {
    const { lines } = await conversation.ask('greet', `EHLO ${name}`, 250);
    return lines.map((line) => line.toUpperCase());
  };
  let offers = await greet();
  if (!isSecureAtOnce) {
    if (!offers.includes('STARTTLS')) throw new MailError('encrypt');
    await conversation.ask('encrypt', 'STARTTLS', 220);
    await conversation.encrypt((socket) => secureConnection(host, { socket }));
    // What was offered before could come from somebody on the line.
    offers = await greet();
  }
  const ways = offers.find((offer) => offer.startsWith('AUTH '))?.split(' ') ?? [];
  if (ways.includes('PLAIN')) {
    await conversation.ask('sign_in', `AUTH PLAIN ${encoded(`\0${user}\0${password}`)}`, 235);
  } else if (ways.includes('LOGIN')) {
    await conversation.ask('sign_in', 'AUTH LOGIN', 334);
    await conversation.ask('sign_in', encoded(user), 334);
    await conversation.ask('sign_in', encoded(password), 235);
  } else {
    throw new MailError('sign_in');
  }
}

function encoded(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64');
}
