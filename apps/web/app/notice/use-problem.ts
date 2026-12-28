import { onBeforeUnmount, shallowRef, type ShallowRef } from 'vue';
import { rememberPerson } from '../session/same-person';
import { showNotice } from './notices';

/**
 * What went wrong in a dialog. Requests go on after it has closed, and then a notice says it. Otherwise
 * somebody would take a change for saved that was refused.
 */
export function useProblem(explain: (error: unknown) => string): {
  problem: ShallowRef<unknown>;
  tell: (error: unknown) => void;
} {
  const problem = shallowRef<unknown>(null);
  const isSamePerson = rememberPerson();
  let isClosed = false;
  onBeforeUnmount(() => {
    isClosed = true;
  });
  return {
    problem,
    tell: (error) => {
      if (!isClosed) problem.value = error;
      else if (isSamePerson()) showNotice({ text: explain(error) });
    },
  };
}
