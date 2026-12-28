import type { Id } from '@zukumi/model';
import type { CommentBody } from '@zukumi/model/service';

interface Mention {
  readonly start: number;
  readonly end: number;
  readonly person: Id;
}

/** What stands in the field, and which parts of it name a person. */
export interface CommentDraft {
  readonly text: string;
  readonly mentions: readonly Mention[];
}

export const emptyDraft: CommentDraft = { text: '', mentions: [] };

/**
 * Takes over what the person has typed. A mention stays as long as nobody changes its letters. The
 * caret tells where equal characters have been added or removed.
 */
export function changeText(
  { text: before, mentions }: CommentDraft,
  text: string,
  caret: number,
): CommentDraft {
  const shortest = Math.min(before.length, text.length);
  const longestEnd = Math.min(shortest, text.length - caret);
  let end = 0;
  while (end < longestEnd && before.at(-1 - end) === text.at(-1 - end)) end += 1;
  let start = 0;
  while (start < shortest - end && before[start] === text[start]) start += 1;
  const by = text.length - before.length;
  return {
    text,
    mentions: mentions.flatMap((mention) => {
      if (mention.end <= start) return [mention];
      const isBehind = mention.start >= before.length - end;
      return isBehind ? [{ ...mention, start: mention.start + by, end: mention.end + by }] : [];
    }),
  };
}

/** The beginning of a name right before the caret, after an "@" that starts a word. */
export interface AskedName {
  readonly start: number;
  readonly query: string;
}

export function askedName({ text, mentions }: CommentDraft, caret: number): AskedName | null {
  const found = /(?:^|[\s(])@([^@\n]{0,40})$/u.exec(text.slice(0, caret));
  const query = found?.[1];
  if (query === undefined) return null;
  const start = caret - query.length - 1;
  return mentions.some((mention) => mention.start === start) ? null : { start, query };
}

/** Whether one of the names begins like this, without regard to case and accents. */
export function matchesName(name: string, query: string): boolean {
  const [whole, wanted] = [plain(name), plain(query)];
  return whole.startsWith(wanted) || whole.split(' ').some((word) => word.startsWith(wanted));
}

function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Puts the name in the place of what was typed, with a space behind it. */
export function insertMention(
  draft: CommentDraft,
  { start, query }: AskedName,
  person: { readonly id: Id; readonly name: string },
): { draft: CommentDraft; caret: number } {
  const typedEnd = start + 1 + query.length;
  const end = start + 1 + person.name.length;
  const rest = draft.text.slice(typedEnd);
  const space = rest.startsWith(' ') ? '' : ' ';
  const text = `${draft.text.slice(0, start)}@${person.name}${space}${rest}`;
  const by = text.length - draft.text.length;
  const others = draft.mentions.map((mention) =>
    mention.start < start
      ? mention
      : { ...mention, start: mention.start + by, end: mention.end + by },
  );
  const mentions = [...others, { start, end, person: person.id }].toSorted(
    (a, b) => a.start - b.start,
  );
  return { draft: { text, mentions }, caret: end + 1 };
}

/** One text below the other. */
export function joinDrafts(first: CommentDraft, second: CommentDraft): CommentDraft {
  if (first.text.trim() === '') return second;
  const start = `${first.text}\n\n`;
  const moved = second.mentions.map((mention) => ({
    ...mention,
    start: mention.start + start.length,
    end: mention.end + start.length,
  }));
  return { text: start + second.text, mentions: [...first.mentions, ...moved] };
}

/** The comment as it is saved, `null` if there is nothing to save. */
export function bodyOf({ text, mentions }: CommentDraft): CommentBody | null {
  const body: CommentBody = [];
  const add = (from: number, to?: number): void => {
    const part = storable(text.slice(from, to));
    if (part !== '') body.push({ type: 'text', text: part });
  };
  let done = 0;
  for (const { start, end, person } of mentions) {
    add(done, start);
    body.push({ type: 'mention', person });
    done = end;
  }
  add(done);
  return trimmed(body);
}

/** Pasted text can contain characters that a comment cannot. */
function storable(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]|\p{Cs}/gu, ' ');
}

function trimmed(body: CommentBody): CommentBody | null {
  const parts = body.flatMap((part, index): CommentBody => {
    if (part.type === 'mention') return [part];
    let { text } = part;
    if (index === 0) text = text.trimStart();
    if (index === body.length - 1) text = text.trimEnd();
    return text === '' ? [] : [{ type: 'text', text }];
  });
  return parts.length === 0 ? null : parts;
}

/** For changing a comment that is already there. */
export function draftOf(body: CommentBody, nameOf: (person: Id) => string): CommentDraft {
  let text = '';
  const mentions: Mention[] = [];
  for (const part of body) {
    const start = text.length;
    text += part.type === 'text' ? part.text : `@${nameOf(part.person)}`;
    if (part.type === 'mention') mentions.push({ start, end: text.length, person: part.person });
  }
  return { text, mentions };
}
