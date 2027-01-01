import type { Id } from '@zukumi/model';
import type { BoardSharing, CreatedLink, ShareLinkWish } from '@zukumi/model/service';
import { watch } from 'vue';
import { currentMe } from '../session/session';

/** How much sooner a link may end than a new one would, to be copied again in its place. */
const toleranceMs = 60 * 60 * 1000;

/**
 * Secrets of the links made in this tab. The server cannot tell them again, and they are kept nowhere
 * else, so that they are gone with the page or the session.
 */
const tokens = new Map<Id, string>();
watch(
  () => currentMe.value?.person.id,
  () => {
    tokens.clear();
  },
  { flush: 'sync' },
);

export function rememberLink({ link, token }: CreatedLink): void {
  tokens.set(link.id, token);
}

/**
 * The secret of a link that does the same as a new one would, also once the organization changes its
 * limit. A server that does not tell which right was chosen leaves that open, so there is none.
 */
export function knownToken(
  { links }: Pick<BoardSharing, 'links'>,
  { right, expiresAt, afterwards = 'none' }: ShareLinkWish,
): string | null {
  const wanted = Date.parse(expiresAt);
  const same = links.find((link) => {
    const end = Date.parse(link.viewOnlyFrom ?? link.expiresAt);
    return (
      tokens.has(link.id) &&
      link.state === 'active' &&
      link.right === right &&
      link.chosenRight === right &&
      (link.viewOnlyFrom === null) === (afterwards === 'none') &&
      end <= wanted &&
      end >= wanted - toleranceMs
    );
  });
  return same === undefined ? null : (tokens.get(same.id) ?? null);
}
