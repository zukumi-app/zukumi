import { failureCode } from '../api/request';

/** Invitations are counted by the hour, so the usual advice to wait a minute would not help. */
export function useInvitationProblem(): (error: unknown) => string {
  const text = useText();
  const problemText = useProblemText();
  return (error) =>
    failureCode(error) === 'rate_limited' ? text('share.tooMany') : problemText(error);
}
