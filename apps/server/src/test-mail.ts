import { randomUUID } from 'node:crypto';
import { ConfigurationError, readConfiguration } from './config.ts';
import { createLogger, describeError } from './log.ts';
import { MailError } from './mail/mail-error.ts';
import { isMailAddress } from './mail/message.ts';
import { sendMail } from './mail/smtp-client.ts';

/** Sends one mail to the given address, so that an operator can try the settings. */
async function sendTest(to = ''): Promise<void> {
  if (!isMailAddress(to)) throw new Error('This is not an address for mail');
  const { mail } = readConfiguration(process.env);
  if (mail === undefined) throw new ConfigurationError(['MAIL_URL'], 'There is no mail server');
  await sendMail(
    mail.server,
    {
      ...{ id: randomUUID(), from: mail.from, to, writtenAt: new Date() },
      subject: 'Test from Zukumi',
      text: 'Zukumi can send mail.\n',
    },
    new AbortController().signal,
  );
}

try {
  await sendTest(process.argv[2]);
  process.stdout.write('The mail server has taken the test mail. Check that it has arrived.\n');
} catch (error) {
  // Only the step and the code. The words of a mail server often contain the address.
  const isExplained = error instanceof MailError || error instanceof ConfigurationError;
  createLogger().fatal(
    'test mail failed',
    isExplained ? { reason: error.message } : describeError(error),
  );
  process.exitCode = 1;
}
