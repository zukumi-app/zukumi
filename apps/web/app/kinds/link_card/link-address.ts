import { linkSchema } from '@zukumi/model';

/** The address a text consists of, `null` for everything else. Nothing is ever loaded from it. */
export function linkIn(text: string): string | null {
  const trimmed = text.trim();
  const address = /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;
  return linkSchema.safeParse(address).success ? address : null;
}

/** The same for a field that asks for an address, where people leave out how it begins. */
export function addressIn(text: string): string | null {
  const trimmed = text.trim();
  const known = linkIn(trimmed);
  if (known !== null) return known;
  if (/^[^\s@:/]+@[^\s@:/]+\.[^\s@:/]+$/.test(trimmed)) return linkIn(`mailto:${trimmed}`);
  return /^[^\s@:/]+\.[^\s@:/.]{2,}([:/?#]\S*)?$/.test(trimmed)
    ? linkIn(`https://${trimmed}`)
    : null;
}

/** The part of an address that tells people where it leads. */
export function targetOf(address: string): string {
  if (!URL.canParse(address)) return address;
  const { protocol, host, pathname } = new URL(address);
  return protocol === 'mailto:' ? pathname : host.replace(/^www\./, '');
}
