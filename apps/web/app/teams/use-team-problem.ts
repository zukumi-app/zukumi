import { failureCode } from '~/api/request';

const known = ['not_found', 'last_owner', 'team_not_empty', 'quota_exceeded'] as const;

/** The usual texts speak of boards. Here the same codes are about teams and their members. */
export function useTeamProblem(): (error: unknown) => string {
  const text = useText();
  const problemText = useProblemText();
  return (error) => {
    const code = known.find((candidate) => candidate === failureCode(error));
    return code === undefined ? problemText(error) : text(`teams.problem.${code}`);
  };
}
