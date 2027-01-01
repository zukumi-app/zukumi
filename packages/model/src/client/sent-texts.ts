import type { RichText } from '../rich-text.ts';
import { isSameValue } from '../values.ts';

/** From this version on the note has this text, or none if it is deleted. */
export interface SentText {
  readonly version: number;
  readonly content: RichText | null;
}

/** Missing if nobody has kept them. */
export type SentTexts = readonly SentText[] | undefined;

/** Many more only come together without a connection, and then the server cannot have them. */
const mostSent = 10;

/** Adds what is sent next to what the server has confirmed last or has not answered yet. */
export function withSent(sent: SentTexts, next: SentText): SentTexts {
  if (sent === undefined || sent.length >= mostSent) return sent;
  const last = sent.at(-1);
  const isKnown = last !== undefined && isSameValue(last.content, next.content);
  return isKnown ? sent : [...sent, next];
}

/** Forgets what the server has replaced by the version it confirms. */
export function sentSince(sent: SentTexts, confirmed: SentText, latest: number): SentTexts {
  if (confirmed.version === latest) return [confirmed];
  const index = sent?.findLastIndex(({ version }) => version <= confirmed.version) ?? 0;
  return sent?.slice(Math.max(0, index));
}
