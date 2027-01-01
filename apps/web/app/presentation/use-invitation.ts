import type { PersonRef } from '@zukumi/model/service';
import { onScopeDispose, shallowRef, type Ref } from 'vue';

export type InvitationState =
  /** The person can still decide to stay. */
  | { readonly type: 'announced'; readonly by: PersonRef; readonly seconds: number }
  /** Was busy, so the way to the slides stays open. */
  | { readonly type: 'missed'; readonly by: PersonRef };

export interface InvitationPorts {
  /** Whether the person is writing or dragging. */
  isBusy: () => boolean;
  /** Whether the person can see the invitation, and it is certain to be still valid. */
  isSeen: () => boolean;
  join: () => void;
}

const second = 1000;
const noticeMs = 5 * second;

/** A presentation takes over the view for a while, so it is announced, and nobody busy is moved. */
export function useInvitation({ isBusy, isSeen, join }: InvitationPorts): {
  state: Readonly<Ref<InvitationState | null>>;
  invite: (by: PersonRef) => void;
  /** The person has decided, whichever way. */
  settle: () => void;
} {
  const state = shallowRef<InvitationState | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function settle(): void {
    clearTimeout(timer);
    state.value = null;
  }

  function count(by: PersonRef, endsAt: number): void {
    const rest = endsAt - Date.now();
    if (rest > 0) {
      state.value = { type: 'announced', by, seconds: Math.ceil(rest / second) };
      const pause = rest % second;
      timer = setTimeout(goOn, pause === 0 ? second : pause, by, endsAt);
    } else if (isBusy()) state.value = { type: 'missed', by };
    else {
      settle();
      join();
    }
  }

  /** The time to decide begins anew for whoever could not see the invitation. */
  function goOn(by: PersonRef, endsAt: number): void {
    count(by, isSeen() ? endsAt : Date.now() + noticeMs);
  }

  onScopeDispose(settle);
  return {
    state,
    invite: (by) => {
      settle();
      count(by, Date.now() + noticeMs);
    },
    settle,
  };
}
