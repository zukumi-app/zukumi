import { expect, it } from 'vitest';
import { linkCharacters, linkSchema, storedLinkSchema } from './links.ts';

it.each([
  'https://example.com',
  'http://example.com:8080/a/b?c=d&e=%20#f',
  'https://sub.exämple.org/straße',
  'https://[2001:db8::1]/',
  'HTTPS://EXAMPLE.COM/',
  'mailto:someone@example.com?subject=Hello',
])('OBJ-12 AK2: with %s should allow the link', (address) => {
  expect(linkSchema.safeParse(address).success).toBe(true);
});

it.each([
  'javascript:alert(1)',
  ' https://example.com',
  'https://example.com/a b',
  'https://user@example.com/',
  'https://example.com\\@evil.example/',
  'https:///example.com',
  'https://',
  'data:text/html,hi',
  'ftp://example.com',
  'file:///etc/hosts',
  '//example.com',
  'java\nscript:alert(1)',
  'https://example.com/\u0000',
  `https://example.com/${'a'.repeat(linkCharacters)}`,
])('OBJ-12 AK2: with %j should refuse the link', (address) => {
  expect(linkSchema.safeParse(address).success).toBe(false);
});

it.each(['https://a:99999', 'https://1.2.3.4.5', 'https://[::1::]'])(
  'OBJ-12 AK2: with %s, which no browser understands, should only read what was saved',
  (address) => {
    const [added, saved] = [linkSchema, storedLinkSchema].map(
      (schema) => schema.safeParse(address).success,
    );

    expect({ added, saved }).toEqual({ added: false, saved: true });
  },
);
