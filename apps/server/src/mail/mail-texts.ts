import type { Language } from '@zukumi/model';
import { z } from 'zod';
import { readContent } from '../content.ts';

const textSchema = z.strictObject({ subject: z.string().min(1), text: z.string().min(1) });
const mailTextsSchema = z.strictObject({
  invited: textSchema,
  /** Stands for a name that must not be shown. */
  somebody: z.string().min(1),
});

/** Counts whole characters, so that none is cut in half. */
const longestName = /^.{0,100}/u;
/** Would let a name turn the words around it or begin a line of its own. */
const misleading =
  /[\p{Cc}\p{Zl}\p{Zp}\u{61c}\u{200e}\u{200f}\u{202a}-\u{202e}\u{2066}-\u{2069}]+/gu;
/** Mail programs would make a link of it. */
const likeLink = /:\/\/|www\./i;

export interface MailWords {
  readonly subject: string;
  readonly text: string;
}

/** Never names the board, because whoever reads the mail may be somebody else. */
export function invitationWords(
  language: Language,
  { name, board }: { readonly name: string; readonly board: URL },
): MailWords {
  const { invited, somebody } = mailTextsSchema.parse(readContent(language, 'mail'));
  const { subject, text } = invited;
  const values: Readonly<Record<string, string>> = {
    name: likeLink.test(name) ? somebody : inOneLine(name),
    board: board.href,
  };
  return {
    subject,
    text: text.replaceAll(/\{(\w+)\}/g, (placeholder, key: string) => values[key] ?? placeholder),
  };
}

function inOneLine(name: string): string {
  return longestName.exec(name.replaceAll(misleading, ' ').trim())?.[0] ?? '';
}
