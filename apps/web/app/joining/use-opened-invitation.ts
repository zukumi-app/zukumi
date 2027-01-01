import type { Invitation, Joined } from '@zukumi/model/service';
import { shallowRef, type ShallowRef } from 'vue';
import { failureCode } from '../api/request';
import { keepInviter } from './inviter';
import { keptInvitation } from './kept-invitation';
import { acceptInvitation, openInvitation } from './routes';

type OpenInvitation = Extract<Invitation, { state: 'open' }>;

export interface InvitationPorts {
  /** Whether the person comes from the board they have just left. */
  readonly hasLeft: () => boolean;
  /** Gets the page ready for whoever looks at the invitation. */
  readonly prepare: (invitation: OpenInvitation) => Promise<void>;
  readonly enter: (joined: Joined) => Promise<void>;
}

export interface OpenedInvitation {
  /** `null` while loading. */
  readonly invitation: ShallowRef<Invitation | { readonly state: 'unknown' | 'left' } | null>;
  readonly problem: ShallowRef<unknown>;
  readonly isBusy: ShallowRef<boolean>;
  readonly load: () => Promise<void>;
  /** Joins the board that is shown. */
  readonly join: (send: (token: string) => Promise<Joined>) => Promise<void>;
}

function isUnknown(error: unknown): boolean {
  return ['not_found', 'invalid_request'].includes(failureCode(error));
}

/** The board may be out of reach before it could name anybody. */
function enter(
  ports: InvitationPorts,
  joined: Joined,
  { invitedBy }: OpenInvitation,
): Promise<void> {
  keepInviter(invitedBy);
  return ports.enter(joined);
}

/** The invitation of the newest link. Another one can be opened in the same tab at any time. */
export function useOpenedInvitation(ports: InvitationPorts): OpenedInvitation {
  const invitation: OpenedInvitation['invitation'] = shallowRef(null);
  const problem = shallowRef<unknown>(null);
  const isBusy = shallowRef(false);
  /** Of the invitation that is shown or loading. A new object for every attempt. */
  let newest: { readonly token: string | null } = { token: null };

  async function open(token: string, isNewest: () => boolean): Promise<void> {
    const found = await openInvitation(token);
    if (!isNewest()) return;
    if (found.state === 'open' && found.you === 'guest_of_this_link') {
      const joined = await acceptInvitation(token);
      if (isNewest()) await enter(ports, joined, found);
      return;
    }
    if (found.state === 'open') await ports.prepare(found);
    if (isNewest()) invitation.value = found;
  }

  async function load(): Promise<void> {
    const own = { token: keptInvitation() };
    newest = own;
    problem.value = null;
    invitation.value = null;
    try {
      if (own.token !== null) await open(own.token, () => own === newest);
      else invitation.value = { state: ports.hasLeft() ? 'left' : 'unknown' };
    } catch (error) {
      if (own !== newest) return;
      if (isUnknown(error)) invitation.value = { state: 'unknown' };
      else problem.value = error;
    }
  }

  async function join(send: (token: string) => Promise<Joined>): Promise<void> {
    const own = newest;
    const shown = invitation.value;
    if (own.token === null || shown?.state !== 'open' || isBusy.value) return;
    isBusy.value = true;
    problem.value = null;
    try {
      const joined = await send(own.token);
      // Joining may have changed who is here, which the other invitation has to know.
      await (own === newest ? enter(ports, joined, shown) : load());
    } catch (error) {
      if (own !== newest) return;
      // The link has ended, or somebody has signed in, while the page was open.
      if (['not_found', 'link_ended', 'forbidden'].includes(failureCode(error))) await load();
      else problem.value = error;
    } finally {
      isBusy.value = false;
    }
  }

  return { invitation, problem, isBusy, load, join };
}
