import type { Id } from '@zukumi/model';
import { onScopeDispose } from 'vue';
import { isLinkGuest } from '../joining/link-guest';
import { onLeftElsewhere } from './other-tabs';
import { currentMe, forgetSession } from './session';
import { forgetTabData } from './tab-data';

/** Signs this tab out as well once the person has done so in another one. */
export function useLeftElsewhere(): void {
  async function follow(person: Id, page: string): Promise<void> {
    const { forgetAndClose } = await import('./leave');
    await forgetAndClose(person, async () => navigateTo(page));
    forgetSession();
  }

  const stop = onLeftElsewhere((person) => {
    // Also in a tab that shows somebody else by now, or nobody.
    forgetTabData(person);
    if (currentMe.value?.person.id !== person) return;
    const page = isLinkGuest.value ? '/join?left' : '/sign-in';
    follow(person, page).catch(() => {
      // Nothing of the person may stay on the page, even if its next part cannot be loaded.
      globalThis.location.assign(page);
    });
  });
  onScopeDispose(stop);
}
