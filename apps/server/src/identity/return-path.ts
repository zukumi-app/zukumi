const overview = '/';
const placeholder = 'http://own.invalid';

/** Path on the own site, or the overview if the wish leads anywhere else. */
export function ownPathOf(wish: string | undefined): string {
  if (wish?.startsWith('/') !== true || !URL.canParse(wish, placeholder)) return overview;
  const { origin, pathname, search, hash } = new URL(wish, placeholder);
  // Dot segments can leave a path that a browser reads as another host.
  if (origin !== placeholder || pathname.startsWith('//')) return overview;
  return pathname + search + hash;
}
