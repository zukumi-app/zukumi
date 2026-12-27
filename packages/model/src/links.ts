import { z } from 'zod';

const host = String.raw`(?:[\p{L}\p{N}](?:[\p{L}\p{N}.\-]*[\p{L}\p{N}])?|\[[0-9a-f:.]+\])`;
/** No name in front of the host: it could pretend to be another site. */
const webAddress = new RegExp(
  String.raw`^https?:\/\/${host}(?::\d{1,5})?(?:[/?#][^\s\\\p{Cc}\p{Cs}]*)?$`,
  'iu',
);
const mailAddress = /^mailto:[^\s\\\p{Cc}\p{Cs}@]+@[^\s\\\p{Cc}\p{Cs}@]+$/iu;

export const linkCharacters = 2_000;

/**
 * Addresses that may be on a board. Everything else could run code or reach into the network. Browsers
 * may still not understand one, for example because of its port.
 */
export const storedLinkSchema = z
  .string()
  .max(linkCharacters)
  .refine((address) => webAddress.test(address) || mailAddress.test(address));

const understood = z.url();

/** Addresses a person may put on a board. */
export const linkSchema = storedLinkSchema.refine(
  (address) => understood.safeParse(address).success,
);
