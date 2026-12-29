import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import type { PictureConfiguration } from '../config.ts';
import { pictureSourceOf } from './picture-source.ts';

const accessToken = randomUUID();
const byClaim: PictureConfiguration = {
  from: 'claim',
  claim: 'picture',
  hosts: ['id.example.org', 'photos.example.org'],
};

it('ZUG-01: with a fixed address should send the token there, whatever the claim says', () => {
  const url = new URL('https://photos.example.org/me');
  const claims = { picture: 'https://elsewhere.example.org/me' };

  const source = pictureSourceOf({ from: 'address', url }, { claims, accessToken });

  expect(source).toEqual({ from: 'address', url, accessToken });
});

it('ZUG-01: with an address in the claim should never send the token there', () => {
  const claims = { picture: 'https://photos.example.org/mira.png' };

  const source = pictureSourceOf(byClaim, { claims, accessToken });

  expect(source).toEqual({ from: 'claim', url: new URL(claims.picture) });
});

it.each([
  ['no claim', {}],
  ['an empty claim', { picture: '' }],
  ['nothing in the claim', { picture: null }],
])('ZUG-01: with %s should know that there is no picture', (_case, claims) => {
  expect(pictureSourceOf(byClaim, { claims, accessToken })).toBe('none');
});

it.each([
  ['another host', 'https://elsewhere.example.org/mira.png'],
  ['a host that only ends alike', 'https://my-photos.example.org.evil.example/mira.png'],
  ['a part of an allowed host', 'https://new.photos.example.org/mira.png'],
  ['another port', 'https://photos.example.org:8443/mira.png'],
  ['no HTTPS', 'http://photos.example.org/mira.png'],
  ['no address', 'mira.png'],
  ['something other than text', 7],
])('ZUG-01: with %s in the claim should load nothing', (_case, picture) => {
  expect(pictureSourceOf(byClaim, { claims: { picture }, accessToken })).toBe('refused');
});
