import { linkSchema } from '@zukumi/model';

/** The address a text consists of, `null` for everything else. Nothing is ever loaded from it. */
export function linkIn(text: string): string | null {
  const trimmed = text.trim();
  const address = /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;
  return linkSchema.safeParse(address).success ? address : null;
}

/** The part of an address that tells people where it leads. */
export function targetOf(address: string): string {
  if (!URL.canParse(address)) return address;
  const { protocol, host, pathname } = new URL(address);
  return protocol === 'mailto:' ? pathname : host.replace(/^www\./, '');
}
