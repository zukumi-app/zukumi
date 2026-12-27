import type { BoardSharing, CreatedLink, Id, ShareLinkCreate } from '@zukumi/model';
import { computed, readonly, shallowRef, type ComputedRef, type Ref } from 'vue';
import { failureCode } from '../api/request';
import { copyWhenReady } from './clipboard';
import { linkAddress } from './links';
import { knownToken, rememberLink } from './made-links';
import * as routes from './routes';

/** A link that was just made or copied again. */
export interface FreshLink {
  readonly address: string;
  readonly isCopied: boolean;
}

export type LinkPerson = BoardSharing['people'][number];

export interface SharingState {
  /** `null` until loaded, and for good if the server offers no links. */
  readonly sharing: Readonly<Ref<BoardSharing | null>>;
  readonly fresh: Readonly<Ref<FreshLink | null>>;
  readonly removed: Readonly<Ref<LinkPerson | null>>;
  readonly problem: Readonly<Ref<unknown>>;
  readonly isBusy: ComputedRef<boolean>;
  load(): Promise<void>;
  /** These answer whether it worked. The first one copies a link again that does the same. */
  create(choice: ShareLinkCreate): Promise<boolean>;
  replace(link: Id): Promise<boolean>;
  revoke(link: Id): Promise<boolean>;
  remove(guest: LinkPerson): Promise<boolean>;
}

export function useBoardSharing(board: Id): SharingState {
  const sharing = shallowRef<BoardSharing | null>(null);
  const fresh = shallowRef<FreshLink | null>(null);
  const removed = shallowRef<LinkPerson | null>(null);
  const problem = shallowRef<unknown>(null);
  const running = shallowRef(false);

  async function load(): Promise<void> {
    try {
      sharing.value = await routes.loadSharing(board);
    } catch (error) {
      if (failureCode(error) !== 'not_found') problem.value = error;
    }
  }

  /** Starts within the click, which copying depends on. */
  async function attempt(action: () => Promise<void>): Promise<boolean> {
    if (running.value) return false;
    running.value = true;
    problem.value = null;
    fresh.value = null;
    removed.value = null;
    try {
      await action();
      await load();
      return true;
    } catch (error) {
      problem.value = error;
      return false;
    } finally {
      running.value = false;
    }
  }

  async function made(created: Promise<CreatedLink>): Promise<string> {
    const answer = await created;
    rememberLink(answer);
    return answer.token;
  }

  /** Reads the list first, because somebody else may have revoked the link. */
  async function sameOrNew(choice: ShareLinkCreate): Promise<string> {
    const current = await routes.loadSharing(board);
    return knownToken(current, choice) ?? made(routes.createLink(board, choice));
  }

  async function copy(token: Promise<string>): Promise<void> {
    const address = token.then((secret) => linkAddress(globalThis.location.origin, secret));
    const copied = copyWhenReady(address);
    fresh.value = { address: await address, isCopied: await copied };
  }

  return {
    sharing: readonly(sharing) as Readonly<Ref<BoardSharing | null>>,
    fresh: readonly(fresh),
    removed: readonly(removed),
    problem: readonly(problem),
    isBusy: computed(() => running.value),
    load,
    create: (choice) => attempt(() => copy(sameOrNew(choice))),
    replace: (link) => attempt(() => copy(made(routes.replaceLink(board, link)))),
    revoke: (link) => attempt(() => routes.revokeLink(board, link)),
    remove: (guest) =>
      attempt(async () => {
        await routes.removeGuest(board, guest.person.id);
        removed.value = guest;
      }),
  };
}
