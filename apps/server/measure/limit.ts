/** What was busy during a measurement. Shares are percent of one processor core, times milliseconds. */
export interface Busy {
  /** The busier one of the two instances, which has one core. */
  readonly instanceCpu: number;
  /** Share of the time in which an instance had to wait, because its core was used up. */
  readonly instanceThrottled: number;
  readonly databaseCpu: number;
  readonly lockWait: number;
  readonly lockHeld: number;
  /** From receiving a change to its confirmation, with the lock. */
  readonly saving: number;
  /** From there until it is sent to the others. */
  readonly distribution: number;
  /** Shortest answer of the database, so nearly nothing but the way there and back. */
  readonly network: number;
  /** How late this program itself gets to its work. */
  readonly observerDelay: number;
}

export type Limit = 'observer' | 'processor' | 'lock' | 'database' | 'network' | 'unclear';

/**
 * Names what most likely takes the time. A busy observer comes first, because it makes all other
 * times longer than they are.
 */
export function limitOf(busy: Busy): Limit {
  if (busy.observerDelay >= 20) return 'observer';
  if (busy.instanceCpu >= 85 || busy.instanceThrottled >= 5) return 'processor';
  if (busy.lockWait >= busy.lockHeld && busy.lockWait >= busy.saving / 3) return 'lock';
  if (busy.lockHeld >= busy.saving / 2 && busy.lockHeld >= 20) return 'database';
  if (busy.network >= 10) return 'network';
  return 'unclear';
}
