import { ApiError } from '../api/request';

const known = [
  'offline',
  'timed_out',
  'board_closed',
  'unavailable',
  'rate_limited',
  'not_found',
  'forbidden',
  'signed_out',
  'version_mismatch',
  'domain_not_allowed',
] as const;

/** Says what happened and what helps. Unknown errors come with the number of the request. */
export function useProblemText(): (error: unknown) => string {
  const text = useText();
  return (error) => {
    if (!(error instanceof ApiError)) return text('problem.otherWithoutId');
    const code = known.find((candidate) => candidate === error.code);
    if (code !== undefined) return text(`problem.${code}`);
    return error.requestId === null
      ? text('problem.otherWithoutId')
      : text('problem.other', { id: error.requestId });
  };
}
