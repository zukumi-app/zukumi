import { linkIn } from './link-address';

/** The same for a field that asks for an address, where people leave out how it begins. */
export function addressIn(text: string): string | null {
  const trimmed = text.trim();
  const known = linkIn(trimmed);
  if (known !== null) return known;
  if (/^[^\s@:/]+@[^\s@:/][^\s@:/.]*\.[^\s@:/]+$/.test(trimmed)) return linkIn(`mailto:${trimmed}`);
  return /^[^\s@:/]+\.[^\s@:/.]{2}[^\s@:/.?#]*([:/?#]\S*)?$/.test(trimmed)
    ? linkIn(`https://${trimmed}`)
    : null;
}
