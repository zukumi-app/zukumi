/** So few characters in a row already tell something about a text, and as many random ones about an id. */
const telling = 8;
const wholeId = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
/** Where an id names its version, which is the same in all of them, and its variant, which is one of four. */
const fixedInId = [14, 19];
const encoded = /[A-Za-z0-9+/_-]{12,}={0,2}/g;

/** One thing somebody has received, with the way it came. */
export interface Heard {
  readonly at: number;
  readonly channel: string;
  readonly text: string;
}

/** Random in every line of a log, so that a part of a secret id would be found there by chance. */
const requestId = /"requestId":"[^"]*"/g;
const noId = 'ffffffff-ffff-4fff-bfff-ffffffffffff';

/**
 * The server draws an id for every answer and names it in a refusal, where a part of a secret id would be
 * found by chance. Only this one id is taken out, so another one in the same place still shows.
 */
export function withoutOwnId(answer: string, id: string | null): string {
  return id === null ? answer : answer.replaceAll(`"requestId":"${id}"`, `"requestId":"${noId}"`);
}

/** The time a place of a guest ends, or the time until which places have ended. */
const timeOfPlaces = /^(ZADD places:\S+|ZREMRANGEBYSCORE places:\S+ -inf) (\d+)/i;
const secondsOfPlace = 10;

/**
 * Places of guests end by the clock of the bus, which also tells when it got the command. Only the time
 * that follows from it is taken out, so any other number still shows.
 */
export function withoutOwnTime(command: string, seconds: number): string {
  return command.replace(timeOfPlaces, (whole, start: string, time: string) => {
    const expected = Math.floor(seconds) + (/^zadd/i.test(start) ? secondsOfPlace : 0);
    // A second may end between the script and the command it gives.
    return [expected - 1, expected].includes(Number(time)) ? `${start} <time>` : whole;
  });
}

/** Names every way on which a part of the secret has arrived, also inside of encoded data, and where first. */
export function tracesOf(secret: string, heard: readonly Heard[]): string[] {
  const parts = partsOf(secret);
  const found = new Map<string, string>();
  for (const [index, { channel, text }] of heard.entries()) {
    const searched =
      channel === 'log' ? text.replaceAll(requestId, (own) => ' '.repeat(own.length)) : text;
    const trace = firstOf(parts, searched);
    if (trace === null) continue;
    const what = `${channel} contains "${trace.part}"`;
    if (!found.has(what)) found.set(what, `${what} ${trace.place} of message ${String(index + 1)}`);
  }
  return [...found.values()];
}

/** The shortest parts that tell something. In an id, only its random characters count. */
function partsOf(secret: string): string[] {
  const isId = wholeId.test(secret);
  const counted = Array.from({ length: secret.length }, (_, index) => index).filter(
    (index) => !isId || (secret[index] !== '-' && !fixedInId.includes(index)),
  );
  return counted.flatMap((start, index) => {
    const end = counted[index + telling - 1];
    return end === undefined ? [] : [secret.slice(start, end + 1).toLowerCase()];
  });
}

function firstOf(parts: readonly string[], text: string): { part: string; place: string } | null {
  for (const { content, place } of readingsOf(text)) {
    const part = parts.find((each) => content.includes(each));
    if (part !== undefined) return { part, place: place(content.indexOf(part)) };
  }
  return null;
}

interface Reading {
  readonly content: string;
  /** Says where in the message something at this index is. */
  readonly place: (index: number) => string;
}

function readingsOf(text: string): Reading[] {
  const decoded = [...text.matchAll(encoded)].map((match) => ({
    content: Buffer.from(match[0], 'base64').toString('latin1').toLowerCase(),
    place: () => `in the data encoded at character ${String(match.index + 1)}`,
  }));
  const place = (index: number): string => `at character ${String(index + 1)}`;
  return [{ content: text.toLowerCase(), place }, ...decoded];
}
