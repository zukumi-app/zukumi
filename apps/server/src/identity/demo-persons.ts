import { createHash } from 'node:crypto';
import type { Id, Role } from '@zukumi/model';
import type { DemoPerson } from '@zukumi/model/service';

export const demoIssuer = 'demo';

/** All of them are made up. The key is their identity and must stay the same. */
export const demoPersons: readonly DemoPerson[] = (
  [
    { key: 'mira', name: 'Mira Sandhoff', color: 'berry', persona: 'owner' },
    { key: 'jonas', name: 'Jonas Perlich', color: 'ocean', persona: 'admin' },
    { key: 'aylin', name: 'Aylin Torun', color: 'violet', persona: 'member' },
    { key: 'lotte', name: 'Lotte Winkelried', color: 'copper', persona: 'guest' },
    { key: 'emil', name: 'Emil Brandstetter', color: 'indigo', persona: 'viewer' },
  ] as const
).map((person) => ({ id: demoId(`account/${person.key}`), ...person }));

/** Viewing only is not a role but an entry at the board. */
export function roleOf({ persona }: DemoPerson): Role {
  return persona === 'viewer' ? 'member' : persona;
}

/** The same id in every installation, in the form of a random one. */
export function demoId(name: string): Id {
  const bytes = createHash('sha256').update(`zukumi/demo/${name}`).digest().subarray(0, 16);
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x40, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
  return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
