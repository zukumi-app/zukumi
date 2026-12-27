import { failureCode } from '../api/request';

/** Why a template could not be put on the board, or the list of them not be loaded. */
export function useTemplateProblem(): (error: unknown) => string {
  const text = useText();
  const problemText = useProblemText();
  return (error) => {
    const code = failureCode(error);
    if (code === 'round_running') return text('templates.paused');
    return code === 'quota_exceeded' ? text('templates.full') : problemText(error);
  };
}
