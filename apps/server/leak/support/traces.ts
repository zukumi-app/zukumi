/** So few characters in a row already tell something about a text. */
const telling = 8;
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

/** Names every way on which a part of the secret has arrived, also inside of encoded data. */
export function tracesOf(secret: string, heard: readonly Heard[]): string[] {
  const parts = Array.from({ length: secret.length - telling + 1 }, (_, start) =>
    secret.slice(start, start + telling).toLowerCase(),
  );
  const found = heard.flatMap(({ channel, text }) => {
    const searched = channel === 'log' ? text.replaceAll(requestId, '') : text;
    const part = readingsOf(searched).flatMap(
      (reading) => parts.find((each) => reading.includes(each)) ?? [],
    )[0];
    return part === undefined ? [] : [`${channel} contains "${part}"`];
  });
  return [...new Set(found)];
}

function readingsOf(text: string): string[] {
  const decoded = [...text.matchAll(encoded)].map(([token]) =>
    Buffer.from(token, 'base64').toString('latin1').toLowerCase(),
  );
  return [text.toLowerCase(), ...decoded];
}
