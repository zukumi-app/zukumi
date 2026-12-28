import { ApiError } from '../api/request';
import { wayBackToBoard } from '../joining/link-guest';
import { isSignedIn } from '../session/session';

/** Every page needs a session unless it says otherwise. */
export default defineNuxtRouteMiddleware(async (to) => {
  if (to.meta['isPublic'] === true) return;
  if (!isSignedIn.value) {
    try {
      await usePreferences().start();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'signed_out') {
        return navigateTo({ path: '/sign-in', query: { returnTo: to.fullPath } });
      }
      throw error;
    }
  }
  const detour = wayBackToBoard(to.path);
  if (detour !== null) return navigateTo(detour, { replace: true });
});
