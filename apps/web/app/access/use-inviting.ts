import type { Right } from '@zukumi/model';
import {
  accessInvitationSchema,
  type AccessInvitation,
  type InvitedPerson,
  type PersonRef,
} from '@zukumi/model/service';
import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import { isAddress, personMeant, personsMatching } from './access';

type GivenRight = Exclude<Right, 'none'>;

interface InvitingPorts {
  candidates: () => readonly PersonRef[];
  nameOf: (person: PersonRef) => string;
  send: (invitation: AccessInvitation) => Promise<InvitedPerson>;
  onInvited: (now: InvitedPerson) => void;
  /** With what was typed, because the field can hold something else by then. */
  onRefused: (error: unknown, sent: string) => void;
}

export interface Inviting {
  readonly typed: Readonly<ShallowRef<string>>;
  readonly right: ShallowRef<GivenRight>;
  readonly matching: ComputedRef<PersonRef[]>;
  readonly person: ComputedRef<PersonRef | undefined>;
  /** What the person in the field gets, also if another right has been chosen since. */
  readonly rightToCome: ComputedRef<GivenRight>;
  /** What has been sent and waits for its answer. */
  readonly sent: Readonly<ShallowRef<string | null>>;
  type: (value: string) => void;
  pick: (person: PersonRef) => void;
  /** `null` if it is neither somebody known nor an address. */
  wanted: () => AccessInvitation | null;
  /** Answers whether the field is free for the next one. */
  invite: (invitation: AccessInvitation) => Promise<boolean>;
}

/** Whom somebody wants to invite by name or address, one after the other. */
export function useInviting(ports: InvitingPorts): Inviting {
  const { candidates, nameOf } = ports;
  const typed = shallowRef('');
  const picked = shallowRef<PersonRef>();
  const right = shallowRef<GivenRight>('edit');
  const waiting = shallowRef<{ readonly typed: string; readonly right: GivenRight } | null>(null);
  const person = computed(() => personMeant(candidates(), picked.value, typed.value, nameOf));

  function type(value: string): void {
    typed.value = value;
    picked.value = undefined;
  }

  async function invite(invitation: AccessInvitation): Promise<boolean> {
    const sent = typed.value;
    waiting.value = { typed: sent, right: invitation.right };
    try {
      ports.onInvited(await ports.send(invitation));
    } catch (error) {
      ports.onRefused(error, sent);
      return false;
    } finally {
      waiting.value = null;
    }
    if (typed.value !== sent) return false;
    type('');
    return true;
  }

  return {
    typed,
    right,
    person,
    matching: computed(() => personsMatching(candidates(), typed.value, nameOf)),
    rightToCome: computed(() =>
      waiting.value?.typed === typed.value ? waiting.value.right : right.value,
    ),
    sent: computed(() => waiting.value?.typed ?? null),
    type,
    pick: (chosen) => {
      typed.value = nameOf(chosen);
      picked.value = chosen;
    },
    wanted: () => {
      if (person.value !== undefined) return { person: person.value.id, right: right.value };
      const byAddress = { email: typed.value.trim(), right: right.value };
      return isAddress(typed.value)
        ? (accessInvitationSchema.safeParse(byAddress).data ?? null)
        : null;
    },
    invite,
  };
}
