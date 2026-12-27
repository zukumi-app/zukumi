/** Accepts only paths of this application, everything else leads to the overview. */
export function internalPath(target: unknown): string {
  if (typeof target !== 'string') return '/';
  const base = 'http://internal.invalid';
  if (!target.startsWith('/') || !URL.canParse(target, base)) return '/';
  const url = new URL(target, base);
  return url.origin === base ? url.pathname + url.search + url.hash : '/';
}
