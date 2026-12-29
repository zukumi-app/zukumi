import { lookup } from 'node:dns';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { request, type RequestOptions } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { readBody } from '../http/read-body.ts';
import { isInternalAddress, isPublicAddress } from './public-address.ts';

const longestMs = 10_000;
const mostBytes = 5 * 1024 * 1024;
/** The provider knows the person, but has no picture of them. */
const withoutPicture = new Set([204, 404, 410]);

export type RefusedReason = 'not_https' | 'has_credentials' | 'not_reachable' | 'unexpected_status';

/** Says nothing about whether there is a picture. The address stays out, because it can be secret. */
export class DownloadRefused extends Error {
  override readonly name = 'DownloadRefused';
  readonly code: RefusedReason;

  constructor(code: RefusedReason) {
    super(`The picture was not loaded: ${code}`);
    this.code = code;
  }
}

/** An address the operator has set gets the access token. One from an answer never does. */
export type PictureSource =
  | { readonly from: 'address'; readonly url: URL; readonly accessToken: string }
  | { readonly from: 'claim'; readonly url: URL };

type Connect = (
  url: URL,
  options: RequestOptions,
  answered: (response: IncomingMessage) => void,
) => ClientRequest;

/** What a test replaces, because it has neither a certificate nor an address of the internet. */
export interface Network {
  readonly connect: Connect;
  readonly lookup: LookupFunction;
}

/**
 * Checked at the moment of connecting. A name that is checked before could lead somewhere else by then.
 */
function guarded(resolve: LookupFunction, isAllowed: (address: string) => boolean): LookupFunction {
  return (hostname, options, done) => {
    resolve(hostname, options, (error, found, family) => {
      if (error !== null) {
        done(error, found, family);
        return;
      }
      const addresses = Array.isArray(found) ? found.map(({ address }) => address) : [found];
      const areAllowed = addresses.length > 0 && addresses.every(isAllowed);
      done(areAllowed ? null : new DownloadRefused('not_reachable'), found, family);
    });
  };
}

/** The operator may choose a provider in their own network. An answer may only lead to the internet. */
function reachableFrom({ from }: PictureSource): (address: string) => boolean {
  if (from === 'claim') return isPublicAddress;
  return (address) => isPublicAddress(address) || isInternalAddress(address);
}

const internet: Network = { connect: request, lookup };

/** Returns `null` if there is no picture. Follows no redirection, and fails with anything unexpected. */
export async function downloadPicture(
  source: PictureSource,
  { connect, lookup: find }: Network = internet,
): Promise<Buffer | null> {
  const { url } = source;
  const isAllowed = reachableFrom(source);
  requireSafe(url, isAllowed);
  const { promise, resolve, reject } = Promise.withResolvers<IncomingMessage>();
  const asking = connect(
    url,
    {
      // A connection of its own, so that none is used again that was opened with other checks.
      agent: false,
      lookup: guarded(find, isAllowed),
      signal: AbortSignal.timeout(longestMs),
      headers: {
        accept: 'image/webp, image/png, image/jpeg',
        ...(source.from === 'address' && { authorization: `Bearer ${source.accessToken}` }),
      },
    },
    resolve,
  );
  asking.on('error', reject);
  asking.end();
  try {
    const response = await promise;
    const { statusCode = 0 } = response;
    if (withoutPicture.has(statusCode)) return null;
    if (statusCode !== 200) throw new DownloadRefused('unexpected_status');
    const bytes = await readBody(response, { bytes: mostBytes, milliseconds: longestMs });
    return isBlank(bytes) ? null : bytes;
  } finally {
    asking.destroy();
  }
}

function requireSafe(
  { protocol, username, password, hostname }: URL,
  isAllowed: (address: string) => boolean,
): void {
  if (protocol !== 'https:') throw new DownloadRefused('not_https');
  if (username !== '' || password !== '') throw new DownloadRefused('has_credentials');
  // Nobody looks up an address that is given as a number.
  const address = hostname.replace(/^\[|\]$/g, '');
  if (isIP(address) !== 0 && !isAllowed(address)) throw new DownloadRefused('not_reachable');
}

/** Some providers answer with a single transparent point instead of saying that there is nothing. */
function isBlank(bytes: Buffer): boolean {
  if (bytes.length === 0) return true;
  const isGif = /^GIF8[79]a/.test(bytes.toString('latin1', 0, 6));
  return isGif && bytes.length >= 10 && bytes.readUInt16LE(6) === 1 && bytes.readUInt16LE(8) === 1;
}
