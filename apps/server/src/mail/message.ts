import { z } from 'zod';

/** One plain text for one person. */
export interface Mail {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly writtenAt: Date;
}

/** RFC 5321 allows no longer path. Only ASCII, no line breaks, no brackets, no lists. */
const addressSchema = z.email().max(254);

/** Encoded and with the marks around them, they fit in a line of 76, also behind the name of the field. */
const wordBytes = 39;

export function domainOf(address: string): string {
  return address.slice(address.lastIndexOf('@') + 1);
}

/** Has to be asked again right before sending, because the address becomes part of a command. */
export function isMailAddress(value: string): boolean {
  return addressSchema.safeParse(value).success;
}

/** The mail as it travels. No line of it starts with a dot. */
export function encodeMail({ id, from, to, subject, text, writtenAt }: Mail): string {
  return [
    `From: Zukumi <${from}>`,
    `To: <${to}>`,
    `Subject: ${encodeWords(subject)}`,
    `Date: ${writtenAt.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${id}@${domainOf(from)}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    'Auto-Submitted: auto-generated',
    '',
    ...linesOf(toBase64(text.replaceAll(/\r\n|\r|\n/g, '\r\n'))),
    '',
  ].join('\r\n');
}

function toBase64(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64');
}

function linesOf(encoded: string): string[] {
  return encoded.match(/.{1,76}/g) ?? [];
}

/** RFC 2047. No character may be split between two words. */
function encodeWords(text: string): string {
  const words = [''];
  for (const character of text) {
    const longer = `${words.at(-1) ?? ''}${character}`;
    if (Buffer.byteLength(longer) > wordBytes) words.push(character);
    else words[words.length - 1] = longer;
  }
  return words.map((word) => `=?utf-8?B?${toBase64(word)}?=`).join('\r\n ');
}
