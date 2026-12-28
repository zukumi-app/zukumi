import { expect, it } from 'vitest';
import { linkIn, targetOf } from './link-address';
import { addressIn } from './address-in-text';

it.each([
  ['https://example.com/a?b=c', 'https://example.com/a?b=c'],
  ['  http://example.com \n', 'http://example.com'],
  ['www.example.com/a', 'https://www.example.com/a'],
  ['mailto:mira@example.com', 'mailto:mira@example.com'],
])('ZFL-11 AK2: with "%s" should find the address', (text, address) => {
  expect(linkIn(text)).toBe(address);
});

it.each([
  'javascript:alert(1)',
  'data:text/html,hello',
  'file:///etc/hosts',
  'see https://example.com',
  'https://user@example.com',
  'https://a:99999',
  'example',
  '',
])('OBJ-12 AK2: with "%s" should find none', (text) => {
  expect(linkIn(text)).toBeNull();
});

it.each([
  ['https://www.example.com:8080/a', 'example.com:8080'],
  ['mailto:mira@example.com', 'mira@example.com'],
  ['https://a:99999', 'https://a:99999'],
])('OBJ-12 AK2: with "%s" should name the target', (address, target) => {
  expect(targetOf(address)).toBe(target);
});

it.each([
  ['example.com', 'https://example.com'],
  [' example.com:8080/plan?a=1 ', 'https://example.com:8080/plan?a=1'],
  ['mira@example.com', 'mailto:mira@example.com'],
  ['http://example.com', 'http://example.com'],
])(
  'OBJ-12 AK2: with "%s" typed into the field for an address should complete it',
  (text, address) => {
    expect(addressIn(text)).toBe(address);
  },
);

it.each(['https://', 'garden', 'garden plan.today', 'javascript:alert(1)', 'file.', ''])(
  'OBJ-12 AK2: with "%s" typed into the field for an address should refuse it',
  (text) => {
    expect(addressIn(text)).toBeNull();
  },
);
