import { setDefaultCACertificates } from 'node:tls';
import { afterEach, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import type { Mail } from './message.ts';
import { sendMail } from './smtp-client.ts';
import {
  newCertificate,
  openCounterpart,
  type Certificate,
  type Counterpart,
  type Reaction,
} from './smtp-counterpart.fixture.ts';

const mail: Mail = {
  id: '0193f2a0-0000-7000-8000-000000000001',
  from: 'zukumi@board.example.org',
  to: 'mira@example.org',
  subject: 'Invitation',
  text: 'Open the board',
  writtenAt: new Date('2026-12-30T12:05:00.000Z'),
};
const encoded = (value: string): string => Buffer.from(value).toString('base64');
const plain = `AUTH PLAIN ${encoded(['', 'zukumi', 'a secret'].join('\0'))}`;

let trusted: Certificate;
let unknown: Certificate;
let otherHost: Certificate;
let address: Certificate;
let counterpart: Counterpart | undefined;

beforeAll(() => {
  trusted = newCertificate('localhost');
  unknown = newCertificate('localhost');
  otherHost = newCertificate('mail.example.org');
  address = newCertificate('127.0.0.1');
  setDefaultCACertificates([trusted.cert, otherHost.cert, address.cert]);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await counterpart?.close();
  counterpart = undefined;
});

interface Setting {
  readonly host?: string;
  readonly isSecureAtOnce?: boolean;
  readonly certificate?: Certificate;
  readonly reactions?: Readonly<Record<string, Reaction>>;
  readonly signal?: AbortSignal;
}

/** Sends one mail and tells what the server has heard, and the error if there was one. */
async function send({
  host = 'localhost',
  isSecureAtOnce = false,
  certificate = trusted,
  reactions = {},
  signal = new AbortController().signal,
}: Setting = {}): Promise<{ heard: readonly string[]; error: unknown }> {
  await counterpart?.close();
  counterpart = await openCounterpart(certificate, isSecureAtOnce, reactions);
  const { port, heard } = counterpart;
  const server = { host, port, isSecureAtOnce, user: 'zukumi', password: 'a secret' };
  const error = await sendMail(server, mail, signal).then(
    () => null,
    (reason: unknown) => reason,
  );
  return { heard, error };
}

const commands = (heard: readonly string[]): string[] =>
  heard.filter((line) => /^(plain|secure) (EHLO|STARTTLS|AUTH|MAIL|RCPT|DATA)/.test(line));

const offering = (offers: string): Reaction =>
  `250-mail.example.org\r\n250-STARTTLS\r\n250 ${offers}`;

it('with STARTTLS should send everything but the greeting encrypted', async () => {
  const { heard, error } = await send();

  expect(error).toBeNull();
  expect(commands(heard)).toEqual([
    'plain EHLO board.example.org',
    'plain STARTTLS',
    'secure EHLO board.example.org',
    `secure ${plain}`,
    'secure MAIL FROM:<zukumi@board.example.org>',
    'secure RCPT TO:<mira@example.org>',
    'secure DATA',
  ]);
  expect(heard).toContain(`secure ${encoded('Open the board')}`);
});

it('with encryption from the start should send nothing in the clear', async () => {
  const { heard, error } = await send({ isSecureAtOnce: true });

  expect(error).toBeNull();
  expect(heard.filter((line) => line.startsWith('plain'))).toEqual([]);
  expect(heard).toContain('secure RCPT TO:<mira@example.org>');
});

it('with only LOGIN offered should sign in that way', async () => {
  const steps = ['334 VXNlcm5hbWU6', '334 UGFzc3dvcmQ6', '235 welcome'];
  const { heard, error } = await send({
    reactions: {
      EHLO: offering('AUTH LOGIN'),
      AUTH: (socket) => {
        socket.write(`${steps.shift() ?? '500 no'}\r\n`);
      },
    },
  });

  expect(error).toBeNull();
  expect(heard).toEqual(
    expect.arrayContaining([
      'secure AUTH LOGIN',
      `secure ${encoded('zukumi')}`,
      `secure ${encoded('a secret')}`,
    ]),
  );
});

it.each<[string, Setting, string]>([
  ['no STARTTLS', { reactions: { EHLO: '250 AUTH PLAIN' } }, 'encrypt'],
  ['STARTTLS refused', { reactions: { STARTTLS: '454 not now' } }, 'encrypt'],
  [
    'an answer slipped in before the encryption',
    { reactions: { STARTTLS: '220 go ahead\r\n250 AUTH PLAIN' } },
    'encrypt',
  ],
  ['no known way to sign in', { reactions: { EHLO: offering('AUTH XOAUTH2') } }, 'sign_in'],
])('with %s should keep password and content', async (_name, setting, step) => {
  const { heard, error } = await send(setting);

  expect(error).toMatchObject({ step, isFinal: false });
  expect(heard.filter((line) => /AUTH|MAIL|RCPT|DATA/.test(line))).toEqual([]);
});

it.each([
  [true, '1'],
  [false, '1'],
  [true, '0'],
  [false, '0'],
])(
  'with a wrong certificate should keep password and content (encrypted at once: %s, checked elsewhere: %s)',
  async (isSecureAtOnce, isChecked) => {
    // The runtime warns about the variable, which is the point here.
    vi.spyOn(process, 'emitWarning').mockReturnValue();
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', isChecked);
    for (const certificate of [unknown, otherHost]) {
      const { heard, error } = await send({ isSecureAtOnce, certificate });

      expect(error).toMatchObject({ step: isSecureAtOnce ? 'connect' : 'encrypt', isFinal: false });
      expect(heard.filter((line) => line.startsWith('secure'))).toEqual([]);
    }
  },
);

it.each([true, false])(
  'with an IP address as the host should check the certificate against it (encrypted at once: %s)',
  async (isSecureAtOnce) => {
    const host = '127.0.0.1';
    const right = await send({ host, isSecureAtOnce, certificate: address });
    const wrong = await send({ host, isSecureAtOnce, certificate: trusted });

    expect(right.error).toBeNull();
    expect(wrong.error).toMatchObject({ reason: 'ERR_TLS_CERT_ALTNAME_INVALID', isFinal: false });
    expect(wrong.heard.filter((line) => line.startsWith('secure'))).toEqual([]);
  },
);

it('with nobody listening should name the reason', async () => {
  await send();
  const port = counterpart?.port ?? 0;
  await counterpart?.close();
  counterpart = undefined;
  const server = { host: '127.0.0.1', port, isSecureAtOnce: true, user: '', password: '' };

  await expect(sendMail(server, mail, new AbortController().signal)).rejects.toMatchObject({
    step: 'connect',
    code: null,
    reason: 'ECONNREFUSED',
  });
});

it('with a recipient the server passes on should count the mail as sent', async () => {
  const { error } = await send({ reactions: { RCPT: '251 will forward' } });

  expect(error).toBeNull();
});

it.each([
  ['greeting', 'connect', false],
  ['AUTH', 'sign_in', false],
  ['MAIL', 'sender', false],
  ['RCPT', 'recipient', true],
  ['DATA', 'content', true],
  ['content', 'content', true],
])('with a refusal at %s should say whether to try again', async (name, step, isFinal) => {
  const refused = await send({ reactions: { [name]: '550 mira@example.org is unknown' } });
  const delayed = await send({ reactions: { [name]: '451 later' } });

  expect(refused.error).toMatchObject({ step, code: 550, isFinal });
  expect(String(refused.error)).not.toContain('mira');
  expect(delayed.error).toMatchObject({ step, code: 451, isFinal: false });
});

it('with an answer in pieces and several lines should understand it', async () => {
  const { error } = await send({
    reactions: {
      MAIL: (socket) => {
        socket.write('250-sender');
        setTimeout(() => {
          socket.write(' ok\r\n25');
        }, 20);
        setTimeout(() => {
          socket.write('0 go on\r\n');
        }, 40);
      },
    },
  });

  expect(error).toBeNull();
});

it.each<[string, Reaction]>([
  ['a line far too long', '2'.repeat(20_000)],
  ['lines without an end', '250-more\r\n'.repeat(500)],
  ['something else', 'hello'],
  [
    'the end of the connection',
    (socket) => {
      socket.destroy();
    },
  ],
])('with %s instead of an answer should give up for now', async (_name, reaction) => {
  const { error } = await send({ reactions: { RCPT: reaction } });

  expect(error).toMatchObject({ step: 'recipient', code: null, isFinal: false });
});

it('with the connection gone right after the mail was accepted should count it as sent', async () => {
  const { error } = await send({
    reactions: {
      content: (socket) => {
        socket.end('250 queued\r\n');
      },
    },
  });

  expect(error).toBeNull();
});

it('with a silent server should stop as soon as it is told to', async () => {
  const ending = new AbortController();
  const { error } = await send({
    reactions: {
      MAIL: () => {
        ending.abort();
      },
    },
    signal: ending.signal,
  });

  expect(error).toMatchObject({ step: 'sender', code: null, isFinal: false });
});

it('with everything already ending should not even connect', async () => {
  const { heard, error } = await send({ signal: AbortSignal.abort() });

  expect(error).toMatchObject({ step: 'connect' });
  expect(heard).toEqual([]);
});

it('with an address that is none should send nothing', async () => {
  const server = { host: 'localhost', port: 1, isSecureAtOnce: true, user: '', password: '' };
  const to = 'mira@example.org>\r\nRCPT TO:<jonas@example.org';

  await expect(
    sendMail(server, { ...mail, to }, new AbortController().signal),
  ).rejects.toBeInstanceOf(TypeError);
});

it.each([
  ['the last answer after four minutes less a second', 'content', 239_000, null],
  ['no last answer for longer', 'content', 241_000, { step: 'content', isFinal: false }],
  ['any other answer after half a minute', 'RCPT', 31_000, { step: 'recipient', isFinal: false }],
])('with %s should know how long to wait', async (_name, step, milliseconds, expected) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });

  const { error } = await send({
    reactions: {
      [step]: (socket) => {
        vi.advanceTimersByTime(milliseconds);
        socket.write('250 ok\r\n');
      },
    },
  });

  if (expected === null) expect(error).toBeNull();
  else expect(error).toMatchObject(expected);
});

it('with different codes in one answer should not go on', async () => {
  const { heard, error } = await send({ reactions: { RCPT: '550-unknown\r\n250 ok' } });

  expect(error).toMatchObject({ step: 'recipient', code: null, isFinal: false });
  expect(heard).not.toContain('secure DATA');
});
