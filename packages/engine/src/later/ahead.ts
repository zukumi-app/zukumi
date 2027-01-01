/**
 * Fetches what loads later without waiting for the engine itself, so that both travel together. A
 * failure stays without consequences, because the engine asks again.
 */
export async function fetchLaterParts(): Promise<void> {
  await import('./parts.ts').catch(() => undefined);
}
