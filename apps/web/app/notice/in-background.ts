import { failureCode } from '../api/request';
import { rememberPerson } from '../session/same-person';
import { changeNotice, dismissNotice, showNotice, type Notice } from './notices';

/** Usually the answer is there before that, and a notice would only flash. */
const patienceMs = 300;

/** Says what is going on for as long as it takes. The work can name its progress. */
export async function sayWhile<T>(
  text: string,
  work: (say: (progress: string) => void) => Promise<T>,
): Promise<T> {
  const isSamePerson = rememberPerson();
  let current = text;
  let notice: number | undefined;
  const timer = setTimeout(() => {
    if (isSamePerson()) notice = showNotice({ text: current, stays: true });
  }, patienceMs);
  try {
    return await work((progress) => {
      current = progress;
      if (notice !== undefined) changeNotice(notice, progress);
    });
  } finally {
    clearTimeout(timer);
    if (notice !== undefined) dismissNotice(notice);
  }
}

export interface BackgroundJob<T> {
  /** What is said while it goes on. */
  readonly working: string;
  readonly work: (say: (progress: string) => void) => Promise<T>;
  readonly done: (result: T) => Notice;
  readonly failed: (error: unknown) => string;
  /** Name of the button that starts the same job once more. */
  readonly retry: string;
}

/**
 * Does something while the person goes on, and says how it ended. A failure stays until somebody has
 * seen it, because the dialog with the choices is gone by then.
 */
export async function runInBackground<T>(job: BackgroundJob<T>): Promise<void> {
  const isSamePerson = rememberPerson();
  /** Whoever has signed in meanwhile learns nothing about it. */
  const tell = (notice: Notice): void => {
    if (isSamePerson()) showNotice({ ...notice, outlivesBoard: true });
  };
  let result: T;
  try {
    result = await sayWhile(job.working, job.work);
  } catch (error) {
    const run = (): void => {
      // The notice goes with the person. This is for a press in the last moment.
      if (isSamePerson()) void runInBackground(job);
    };
    // Without the board, a second attempt would silently leave out what was not saved.
    const mayRepeat = failureCode(error) !== 'board_closed';
    tell({
      text: job.failed(error),
      stays: true,
      ...(mayRepeat && { action: { label: job.retry, run } }),
    });
    return;
  }
  tell(job.done(result));
}
