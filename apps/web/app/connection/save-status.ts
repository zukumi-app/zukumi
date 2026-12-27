/** What the header says about saving. `null` while a fresh change is still on its way. */
export type SaveStatus = 'saved' | 'saving' | 'offline' | 'reconnecting' | null;

export interface SaveSituation {
  readonly isLive: boolean;
  /** When the connection was lost, `null` while connected. */
  readonly lostAt: number | null;
  /** When the oldest unconfirmed change was made, `null` if everything is confirmed. */
  readonly waitingSince: number | null;
  /** Whether the person has been told that the connection is gone. */
  readonly wasOffline: boolean;
}

/** Short gaps stay hidden, otherwise the display would flicker in every tunnel. */
export const offlineAfter = 3_000;
export const savingAfter = 1_000;

/** The status and when it changes on its own. */
export function saveStatus(
  { isLive, lostAt, waitingSince, wasOffline }: SaveSituation,
  now: number,
): { status: SaveStatus; nextChange: number | null } {
  if (!isLive && lostAt !== null) {
    if (now >= lostAt + offlineAfter) return { status: 'offline', nextChange: null };
    const { status } = waiting(waitingSince, now);
    return { status, nextChange: lostAt + offlineAfter };
  }
  if (waitingSince === null) return { status: 'saved', nextChange: null };
  if (wasOffline) return { status: 'reconnecting', nextChange: null };
  return waiting(waitingSince, now);
}

function waiting(
  since: number | null,
  now: number,
): { status: SaveStatus; nextChange: number | null } {
  if (since === null) return { status: 'saved', nextChange: null };
  return now >= since + savingAfter
    ? { status: 'saving', nextChange: null }
    : { status: null, nextChange: since + savingAfter };
}
