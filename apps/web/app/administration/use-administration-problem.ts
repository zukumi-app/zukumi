import { failureCode } from '~/api/request';

const known = [
  'belongings_changed',
  'domain_not_allowed',
  'not_found',
  'invalid_request',
  'last_owner',
  'version_mismatch',
] as const;

/** The usual texts speak of boards. Here the same codes are about accounts and settings. */
export function useAdministrationProblem(): (error: unknown) => string {
  const text = useText();
  const problemText = useProblemText();
  return (error) => {
    const code = known.find((candidate) => candidate === failureCode(error));
    return code === undefined ? problemText(error) : text(`administration.problem.${code}`);
  };
}
