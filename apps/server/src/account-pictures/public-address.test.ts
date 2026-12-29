import { expect, it } from 'vitest';
import { isInternalAddress, isPublicAddress } from './public-address.ts';

it.each(['1.1.1.1', '8.8.8.8', '172.32.0.1', '2606:4700::1111', '2a00:1450:4001::5e'])(
  'ZUG-01: with %s should see an address of the internet',
  (address) => {
    expect(isPublicAddress(address)).toBe(true);
  },
);

const inside = [
  ...['10.0.0.1', '100.64.0.1', '172.16.0.1'],
  ...['172.31.255.255', '192.168.1.1', 'fc00::1', 'fd12::1'],
];
const nowhere = [
  ...['0.0.0.0', '127.0.0.1', '169.254.169.254', '198.18.0.1', '224.0.0.1', '255.255.255.255'],
  ...['::', '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::a00:1'],
  ...['fe80::1', 'fe80::1%en0', 'ff02::1', '2001:db8::1', '2002:a00:1::', '2001::1'],
  ...['', 'localhost', '0x7f.1', '127.1'],
];

it.each([...inside, ...nowhere])(
  'ZUG-01: with "%s" should see nothing of the internet',
  (address) => {
    expect(isPublicAddress(address)).toBe(false);
  },
);

it.each(inside)('ZUG-01: with %s should see an internal network', (address) => {
  expect(isInternalAddress(address)).toBe(true);
});

it.each([...nowhere, '8.8.8.8'])('ZUG-01: with "%s" should see no internal network', (address) => {
  expect(isInternalAddress(address)).toBe(false);
});
