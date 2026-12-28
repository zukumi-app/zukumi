import type { Id } from '@zukumi/model';
import type { BoardSharing, CreatedLink, ShareLinkCreate } from '@zukumi/model/service';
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

/** The secret of a link that does the same as a new one would. */
export function knownToken(
  { links }: Pick<BoardSharing, 'links'>,
  { right, expiresAt }: ShareLinkCreate,
): string | null {
  const wanted = Date.parse(expiresAt);
  const same = links.find((link) => {
    const end = Date.parse(link.expiresAt);
    return (
      tokens.has(link.id) &&
      link.state === 'active' &&
      link.right === right &&
      end <= wanted &&
      end >= wanted - toleranceMs
    );
  });
  return same === undefined ? null : (tokens.get(same.id) ?? null);
}
