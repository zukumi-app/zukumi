import type { Id } from '@zukumi/model';
import { onScopeDispose } from 'vue';
import { isLinkGuest } from '../joining/link-guest';
import { closeNotifications } from '../notifications/unread';
import { onLeftElsewhere } from './other-tabs';
import { currentMe, forgetSession } from './session';
import { forgetStoredData, forgetTabData } from './tab-data';

/** Signs this tab out as well once the person has done so in another one. */
export function useLeftElsewhere(): void {
  async function follow(person: Id, page: string): Promise<void> {
    const { forgetAndClose } = await import('./leave');
    await forgetAndClose(person, async () => navigateTo(page));
    forgetSession();
  }

  const stop = onLeftElsewhere((person) => {
    const shown = currentMe.value?.person.id;
    if (shown !== undefined && shown !== person) {
      forgetStoredData(person);
      return;
    }
    // Also in a tab that shows nobody by now.
    forgetTabData(person);
    if (shown === undefined) return;
    // It lies above every page, also the next one.
    closeNotifications();
    const page = isLinkGuest.value ? '/join?left' : '/sign-in';
    follow(person, page).catch(() => {
      // Nothing of the person may stay on the page, even if its next part cannot be loaded.
      globalThis.location.assign(page);
    });
  });
  onScopeDispose(stop);
}
