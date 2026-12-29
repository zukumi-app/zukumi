import { BlockList, isIPv4, isIPv6 } from 'node:net';

/** For networks of their own. */
const internalV4 = [
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const;

/** For the machine itself, for its immediate neighbours or for tests. */
const reservedV4 = [
  ['0.0.0.0', 8],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const;

/** Parts of the public range that carry other addresses inside or lead nowhere. */
const reservedV6 = [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const;

const internal = new BlockList();
for (const [network, prefix] of internalV4) internal.addSubnet(network, prefix, 'ipv4');
internal.addSubnet('fc00::', 7, 'ipv6');

const reserved = new BlockList();
for (const [network, prefix] of reservedV4) reserved.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of reservedV6) reserved.addSubnet(network, prefix, 'ipv6');

const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');

/** Whether the address belongs to the internet, and not to the network the server stands in. */
export function isPublicAddress(address: string): boolean {
  if (isInternalAddress(address)) return false;
  if (isIPv4(address)) return !reserved.check(address, 'ipv4');
  return isIPv6(address) && publicV6.check(address, 'ipv6') && !reserved.check(address, 'ipv6');
}

/** Whether the address belongs to a network of its own, but not to the machine itself. */
export function isInternalAddress(address: string): boolean {
  if (isIPv4(address)) return internal.check(address, 'ipv4');
  return isIPv6(address) && internal.check(address, 'ipv6');
}
