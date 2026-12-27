import type { IncomingHttpHeaders } from 'node:http';

const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];

/** Whether an address can only be reached from the same machine. */
export function isLoopback({ hostname }: URL): boolean {
  return loopbackHosts.includes(hostname);
}

/**
 * Whether a request was meant for this server. Anybody can point the name of an own site to it, and
 * then the browser takes both for the same. On the own machine every name of it counts.
 */
export function isOwnHost({ host }: IncomingHttpHeaders, publicOrigin: URL): boolean {
  if (host === publicOrigin.host) return true;
  const port = publicOrigin.port === '' ? '' : `:${publicOrigin.port}`;
  return isLoopback(publicOrigin) && loopbackHosts.some((name) => host === `${name}${port}`);
}

/** Compares hosts only, because the scheme is unknown behind a proxy that terminates TLS. */
export function isSameOrigin({ origin, host }: IncomingHttpHeaders): boolean {
  return origin !== undefined && URL.canParse(origin) && new URL(origin).host === host;
}
