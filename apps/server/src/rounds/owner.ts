import { createHmac } from 'node:crypto';
import type { Id } from '@zukumi/model';
import type { Session } from '../identity/sessions.ts';
import type { StoredRound } from './round-store.ts';

/**
 * Tells whose note it is. In anonymous rounds only the session itself can calculate the value, because
 * its secret is in no database, on no bus and in no log.
 */
export function ownerIn(
  { id, names }: Pick<StoredRound, 'id' | 'names'>,
  { person, secret }: Pick<Session, 'person' | 'secret'>,
): Buffer {
  return names === 'anonymous'
    ? createHmac('sha256', secret).update(id).digest()
    : ownerFrom(person.id);
}

/** Only for rounds with names. */
export function ownerFrom(person: Id): Buffer {
  return Buffer.from(person.replaceAll('-', ''), 'hex');
}

/** The other way round, only for rounds with names. */
export function personFrom(owner: Buffer): Id {
  return owner.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
