import { createHash } from 'node:crypto';
import { decodeStateVector, encodeStateVectorFromUpdate } from 'yjs';
import { z } from 'zod';
import type { Heard } from './traces.ts';

/**
 * What the instances write for the operation. It contains durations, so it is only searched for the
 * hidden text and not compared.
 */
const log = 'log';
const idsSchema = z.array(z.string());
const headersSchema = z.array(z.tuple([z.string(), z.string()]));

/**
 * Numbers of people, notes and database connections in regular reports. Which changes a report sums up
 * depends on the moment it is sent.
 */
const counts: Readonly<Record<string, readonly string[]>> = {
  welcome: ['.people[]'],
  presence: ['.joined[]', '.changed[]', '.left[]'],
  people: ['.people[]'],
  hsetex: ['[]'],
  round_progress: ['.notes[]', '.notes[].count', '.done', '.total'],
  vote_progress: ['.done', '.total'],
  '/health/metrics': ['.zukumi_database_connections_used', '.zukumi_database_connections_awaited'],
};
/**
 * Somebody who points at something is reported with the next bundle or summary, and which one that is
 * depends on the moment. What it says is compared. Nobody points at anything until Incognito has ended.
 */
const listsOfReports = ['.joined[]', '.changed[]', '.people[]'];
const anyReport = '<any report>';
/** More than there are in a scene. A higher number would come from somewhere else. */
const atMostCounted = 20;
/** Come as often as time allows. Their values are compared, their number is not. */
const irregular = ['presence', 'people', 'hsetex', 'round_progress', 'vote_progress'];
/**
 * Every report of the people also keeps the places of the guests. A guest who arrives asks for a place
 * with more commands than these, and those are counted.
 */
const keepingPlaces = /^(?:(?:zadd|expire) places:|eval\s.*\s1 places:)/is;

/**
 * Every value somebody has received with its place in the message, the length of every list and the
 * size of every answer. It stays the same if the same things happen twice. Only the order of lists is
 * left out, because it depends on random ids.
 */
export function shapesOf(heard: readonly Heard[]): string[] {
  const shapes = heard
    .filter(({ channel }) => channel !== log)
    .flatMap(({ channel, text }) => {
      const counted = counts[messageOf(channel)] ?? [];
      return partsOf(withoutSessions(text)).flatMap((part) =>
        valuesIn(part).map(({ path, value }) => {
          const isCount =
            typeof value === 'number' && value <= atMostCounted && counted.includes(path);
          const shown = isCount ? '<count>' : withoutChance(shownAs(path, value));
          const place = placeOf(isWorkshop(part) ? 'workshop' : channel, path);
          return `${withoutChance(place)} ${shown}`;
        }),
      );
    });
  return [...new Set(shapes)].toSorted();
}

function placeOf(channel: string, path: string): string {
  const source = path.startsWith(anyReport) ? channel.replace(/people$/, 'presence') : channel;
  return `${source}: ${path}`;
}

function isPointing(presence: unknown): boolean {
  return (
    typeof presence === 'object' &&
    presence !== null &&
    'pointer' in presence &&
    presence.pointer !== null
  );
}

/** The secret of a link is random, so only its length can say something. */
function shownAs(path: string, value: unknown): string {
  return path === '.token' && typeof value === 'string'
    ? `<${String(value.length)} characters>`
    : JSON.stringify(value);
}

/** How many messages of each kind somebody has received, apart from regular reports. */
export function numbersOf(heard: readonly Heard[]): string[] {
  const counted = heard.filter(
    ({ channel, text }) =>
      channel !== log && !irregular.includes(messageOf(channel)) && !keepingPlaces.test(text),
  );
  return [...Map.groupBy(counted, ({ channel }) => channel)]
    .map(([channel, messages]) => `${channel}: ${String(messages.length)} times`)
    .toSorted();
}

/** The type of a message, the command on the bus or the path of a route. */
function messageOf(channel: string): string {
  return channel.split(' ').at(-1) ?? '';
}

/** Answers have a status and headers in front, commands of the bus their name and key. */
function partsOf(text: string): unknown[] {
  const answer = /^(\d{3}) (\[\[.*?\]\]|\[\]) (.*)$/s.exec(text);
  if (answer !== null) {
    const [, status, headers = '[]', body = ''] = answer;
    return body.startsWith('# HELP ')
      ? [{ status }, metricsIn(body)]
      : [{ status, headers: comparable(headers, body) }, ...partsOf(body)];
  }
  const start = text.search(/[[{]/);
  if (start === -1) return [text];
  const [before, json] = [text.slice(0, start), text.slice(start)];
  try {
    const content: unknown = JSON.parse(json);
    return [
      before,
      ...withWorkshopApart(content),
      { padding: json.length - JSON.stringify(content).length },
    ];
  } catch {
    // Whatever this is, it is compared as a whole.
    return [text];
  }
}

function withWorkshopApart(content: unknown): unknown[] {
  if (typeof content !== 'object' || content === null || !('state' in content)) return [content];
  const { state, ...rest } = content;
  return isWorkshop(state) ? [rest, state] : [content];
}

/** Changes answer with the same state everybody is sent, but quick ones are sent together. */
function isWorkshop(content: unknown): boolean {
  return typeof content === 'object' && content !== null && 'agenda' in content;
}

/** Every number of the operation apart from durations. */
function metricsIn(text: string): object {
  const lines = text.split('\n').filter((line) => !/^#|^$|_seconds/.test(line));
  return Object.fromEntries(
    lines.map((line) => {
      const end = line.lastIndexOf(' ');
      return [line.slice(0, end), Number(line.slice(end))];
    }),
  );
}

/** How well an answer can be compressed depends on random ids, so its real size takes the place. */
function comparable(headers: string, body: string): object {
  const byName = Object.fromEntries(headersSchema.parse(JSON.parse(headers)));
  return Object.hasOwn(byName, 'content-encoding')
    ? { ...byName, 'content-length': `${String(body.length)} before compression` }
    : byName;
}

/** Says nothing new next to the same ids. Any other one could tell of an object nobody may know. */
function fingerprintOf(ids: unknown): string | null {
  const { success, data } = idsSchema.safeParse(ids);
  return success ? createHash('sha256').update(data.toSorted().join()).digest('hex') : null;
}

interface Value {
  readonly path: string;
  readonly value: unknown;
}

function valuesIn(value: unknown, path = ''): Value[] {
  if (Array.isArray(value)) {
    const elements = value.flatMap((each) => valuesIn(each, `${path}[]`));
    return [{ path: `${path}[]`, value: value.length }, ...elements];
  }
  if (typeof value === 'object' && value !== null) {
    const isReport =
      listsOfReports.includes(path) && 'presence' in value && isPointing(value.presence);
    return Object.entries(value).flatMap(([name, each]) => {
      if (name === 'savedAt' && typeof each === 'number') {
        return [{ path: `${path}.savedAt`, value: '<time>' }];
      }
      if (name === 'fingerprint' && 'ids' in value && each === fingerprintOf(value.ids)) {
        return [{ path: `${path}.fingerprint`, value: '<of the ids>' }];
      }
      const isSame = isReport && (name === 'connection' || name === 'presence');
      return valuesIn(each, `${isSame ? anyReport : path}.${name}`);
    });
  }
  return [{ path, value }];
}

/**
 * A saved text names the session it was written in by a random number, which can take one more or one
 * less byte. Everything else in it stays.
 */
function withoutSessions(text: string): string {
  return text.replace(/"state":"([A-Za-z0-9+/]+={0,2})"/g, (whole, state: string) => {
    const bytes = Buffer.from(state, 'base64');
    const sessions = sessionsIn(bytes);
    if (sessions.length === 0) return whole;
    const plain = sessions.reduce(
      (rest, session) => rest.replaceAll(asWritten(session), '<session>'),
      bytes.toString('latin1'),
    );
    return `"state":${JSON.stringify(plain)}`;
  });
}

function sessionsIn(bytes: Uint8Array): number[] {
  try {
    return [...decodeStateVector(encodeStateVectorFromUpdate(bytes)).keys()];
  } catch {
    // Other states are words, which say what they are.
    return [];
  }
}

/** Seven bits in every byte, the lowest first. */
function asWritten(number: number): string {
  const [low, rest] = [number % 128, Math.floor(number / 128)];
  return rest === 0 ? String.fromCharCode(low) : String.fromCharCode(low + 128) + asWritten(rest);
}

function withoutChance(text: string): string {
  return text
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, '<time>');
}
