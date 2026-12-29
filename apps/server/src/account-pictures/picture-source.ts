import { z } from 'zod';
import type { PictureConfiguration } from '../config.ts';
import type { PictureSource } from './download-picture.ts';

/** What the provider has said about a person. */
export interface PictureAnswer {
  readonly claims: Readonly<Record<string, unknown>>;
  readonly accessToken: string;
}

const addressSchema = z.url({ protocol: /^https$/ });

/**
 * Where to load the picture from. `none` if the provider names no picture, `refused` if it names an
 * address the operator has not allowed. Nothing connects to such an address.
 */
export function pictureSourceOf(
  picture: PictureConfiguration,
  { claims, accessToken }: PictureAnswer,
): PictureSource | 'none' | 'refused' {
  if (picture.from === 'address') {
    return { from: 'address', url: picture.url, accessToken };
  }
  const given = claims[picture.claim];
  if (given === undefined || given === null || given === '') return 'none';
  const address = addressSchema.safeParse(given);
  if (!address.success) return 'refused';
  const url = new URL(address.data);
  // With the port, because another one would be another service.
  const isAllowed = picture.hosts.includes(url.host);
  return isAllowed ? { from: 'claim', url } : 'refused';
}
