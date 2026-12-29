import { onSignedIn } from './signed-in-beside';

const warningTime = 10 * 60_000;
/** Longer waits overflow the timer of the browser. */
const longestTimer = 2 ** 31 - 1;

/** Calls back ten minutes before the session ends, at once if it is closer. Returns how to stop. */
export function beforeSessionEnds(expiresAt: string, now: number, warn: () => void): () => void {
  const wait = Math.max(0, Date.parse(expiresAt) - now - warningTime);
  if (wait > longestTimer) return () => undefined;
  const timer = setTimeout(warn, wait);
  return () => {
    clearTimeout(timer);
  };
}

/** When the session ends, as people in the region write a time of day. */
export function endOfSession(expiresAt: string, formats: string): string {
  return new Intl.DateTimeFormat(formats, { timeStyle: 'short' }).format(new Date(expiresAt));
}

/**
 * Signs in in a window of its own, so that the page stays as it is. The page stays in view and would
 * notice nothing by itself, so this calls back once somebody has signed in. Returns how to stop.
 */
export function signInBeside(back: () => void): () => void {
  const other = globalThis.open('/sign-in?returnTo=/signed-in', '_blank', 'width=960,height=800');
  if (other === null) return () => undefined;
  // On the way through a provider the window can seem closed although it is not, so this comes last.
  return onSignedIn(back) ?? whenClosed(other, back);
}

function whenClosed(other: Pick<Window, 'closed'>, back: () => void): () => void {
  const watching = setInterval(() => {
    if (!other.closed) return;
    clearInterval(watching);
    back();
  }, 500);
  return () => {
    clearInterval(watching);
  };
}
