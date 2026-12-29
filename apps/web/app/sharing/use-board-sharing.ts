import type { Id } from '@zukumi/model';
import type { BoardSharing, CreatedLink, ShareLink, ShareLinkWish } from '@zukumi/model/service';
import { computed, readonly, shallowRef, type ComputedRef, type Ref, type ShallowRef } from 'vue';
import { failureCode } from '../api/request';
import { useLocks } from '../api/use-locks';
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
  /** The browser copies one address at a time. */
  readonly isCopying: ComputedRef<boolean>;
  /** Whether something is happening to this link or this person. */
  isBusy: (id: Id) => boolean;
  load: () => Promise<void>;
  /** These answer whether it worked. The first one copies a link again that does the same. */
  create: (choice: ShareLinkWish) => Promise<boolean>;
  change: (link: Id, wish: ShareLinkWish) => Promise<boolean>;
  replace: (link: Id) => Promise<boolean>;
  revoke: (link: Id) => Promise<boolean>;
  remove: (guest: LinkPerson) => Promise<boolean>;
}

const copying = 'copying';

/** Whatever changes at a link can also change what people may do, which others show. */
export function useBoardSharing(board: Id, afterChange?: () => void): SharingState {
  const sharing = shallowRef<BoardSharing | null>(null);
  const fresh = shallowRef<FreshLink | null>(null);
  const removed = shallowRef<LinkPerson | null>(null);
  const problem = shallowRef<unknown>(null);
  const { isLocked, lock } = useLocks();
  const load = loadingInto(board, sharing, problem);

  /** Starts within the click, which copying depends on. Nothing waits for the list. */
  async function attempt(keys: readonly string[], action: () => Promise<void>): Promise<boolean> {
    const letGo = lock(...keys);
    if (letGo === null) return false;
    for (const shown of [problem, fresh, removed]) shown.value = null;
    try {
      await action();
    } catch (error) {
      problem.value = error;
      return false;
    } finally {
      letGo();
    }
    afterChange?.();
    await load();
    return true;
  }

  return {
    sharing: computed(() => sharing.value),
    fresh: readonly(fresh),
    removed: readonly(removed),
    problem: readonly(problem),
    isCopying: computed(() => isLocked(copying)),
    isBusy: (id) => isLocked(id),
    load,
    create: (choice) => attempt([copying], () => copy(fresh, sameOrNew(board, choice))),
    change: (link, wish) => attempt([link], () => routes.changeLink(board, link, wish)),
    replace: (link) =>
      attempt([copying, link], async () => {
        await copy(fresh, made(routes.replaceLink(board, link)));
        mark(sharing, link, 'replaced');
      }),
    revoke: (link) =>
      attempt([link], async () => {
        await routes.revokeLink(board, link);
        mark(sharing, link, 'revoked');
      }),
    remove: (guest) =>
      attempt([guest.person.id], async () => {
        await routes.removeGuest(board, guest.person.id);
        removed.value = guest;
      }),
  };
}

async function made(created: Promise<CreatedLink>): Promise<string> {
  const answer = await created;
  rememberLink(answer);
  return answer.token;
}

/** Reads the list first, because somebody else may have revoked the link. */
async function sameOrNew(board: Id, choice: ShareLinkWish): Promise<string> {
  const current = await routes.loadSharing(board);
  return knownToken(current, choice) ?? made(routes.createLink(board, choice));
}

/** Until the list has been loaded again, so that nobody uses a link once more that is gone. */
function mark(sharing: ShallowRef<BoardSharing | null>, link: Id, state: ShareLink['state']): void {
  const { value } = sharing;
  if (value === null) return;
  const links = value.links.map((each) => (each.id === link ? { ...each, state } : each));
  sharing.value = { ...value, links };
}

function loadingInto(
  board: Id,
  sharing: ShallowRef<BoardSharing | null>,
  problem: ShallowRef<unknown>,
): () => Promise<void> {
  let loads = 0;

  /** Of several answers only the one to the last question counts. */
  async function load(): Promise<void> {
    loads += 1;
    const own = loads;
    try {
      const loaded = await routes.loadSharing(board);
      if (own === loads) sharing.value = loaded;
    } catch (error) {
      if (own === loads && failureCode(error) !== 'not_found') problem.value = error;
    }
  }

  return load;
}

async function copy(fresh: ShallowRef<FreshLink | null>, token: Promise<string>): Promise<void> {
  const address = token.then((secret) => linkAddress(globalThis.location.origin, secret));
  const copied = copyWhenReady(address);
  fresh.value = { address: await address, isCopied: await copied };
}
