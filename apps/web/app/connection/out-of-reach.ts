import type { SessionState } from './session-contract';

/** The session then goes on showing the right that the person had last. */
export function isOutOfReach(session: Pick<SessionState, 'connection'> | null): boolean {
  const connection = session?.connection;
  return (
    connection?.type === 'ended' &&
    (connection.reason === 'no_access' || connection.reason === 'signed_out')
  );
}
