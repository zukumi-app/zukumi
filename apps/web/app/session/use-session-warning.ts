import { onScopeDispose, shallowRef, watch } from 'vue';
import { isLinkGuest } from '../joining/link-guest';
import { changeNotice, dismissNotice, showNotice } from '../notice/notices';
import { hasAnonymousNotes } from '../rounds/anonymous-writing';
import { beforeSessionEnds, endOfSession, signInBeside } from './renew';
import { currentMe, refreshSessionEnd } from './session';

/** Warns on every page before the session ends, and leaves the warning there until somebody acts. */
export function useSessionWarning(): void {
  const text = useText();
  const formats = useFormats();
  const warning = shallowRef<{ readonly id: number; readonly expiresAt: string } | null>(null);
  let stopWaiting: (() => void) | undefined;

  /** Names the time, because the warning stays while the time goes on. */
  function wording(expiresAt: string): string {
    const time = endOfSession(expiresAt, formats.value);
    if (isLinkGuest.value) return text('guest.soon', { time });
    return text(hasAnonymousNotes.value ? 'ended.soonInRound' : 'ended.soon', { time });
  }

  function signIn(): void {
    stopWaiting?.();
    stopWaiting = signInBeside(() => void refreshSessionEnd());
  }

  function warn(expiresAt: string): void {
    const id = showNotice({
      text: wording(expiresAt),
      ...(!isLinkGuest.value && { action: { label: text('ended.signIn'), run: signIn } }),
      stays: true,
      outlivesBoard: true,
      topic: 'session',
    });
    warning.value = { id, expiresAt };
  }

  function withdraw(): void {
    if (warning.value !== null) dismissNotice(warning.value.id);
    warning.value = null;
  }

  watch(
    () => currentMe.value?.sessionExpiresAt,
    (expiresAt, _before, onCleanup) => {
      if (expiresAt === undefined) return;
      let ending: ReturnType<typeof setTimeout> | undefined;
      const stop = beforeSessionEnds(expiresAt, Date.now(), () => {
        warn(expiresAt);
        ending = setTimeout(
          () => {
            withdraw();
            // The person may have signed in again in another tab.
            void refreshSessionEnd();
          },
          Date.parse(expiresAt) - Date.now(),
        );
      });
      onCleanup(() => {
        stop();
        clearTimeout(ending);
        withdraw();
      });
    },
    { immediate: true },
  );

  // An anonymous round can begin or end while the warning stands.
  watch(
    () => warning.value && wording(warning.value.expiresAt),
    (current) => {
      if (warning.value !== null && current !== null) changeNotice(warning.value.id, current);
    },
  );
  onScopeDispose(() => stopWaiting?.());
}
