import type { Id, Right } from '@zukumi/model';
import type { AccessList, InvitedPerson, PersonRef } from '@zukumi/model/service';
import { useProblem } from '~/notice/use-problem';
import { useSavingNotice } from '~/notice/use-saving-notice';
import { isFinal, withoutEntry, withRight, type AccessEntry } from './access';
import { changeMemberDefault, giveAccess, inviteToBoard, removeAccess } from './routes';
import { useAccessList } from './use-access-list';
import { useInvitationProblem } from './use-invitation-problem';

/** What every member of the team may do. */
export const everyMember = 'members';

/** The last change with what applied before, to take it back. */
interface ChangedEntry {
  readonly person: PersonRef;
  readonly before: Right | null;
  readonly now: Right | null;
  readonly canUndo: boolean;
}

type SavingList = ReturnType<typeof useAccessList>;

export interface AccessChanges extends Pick<SavingList, 'access' | 'take' | 'reload' | 'isSaving'> {
  readonly problem: Ref<unknown>;
  readonly failure: ComputedRef<string>;
  readonly changed: Readonly<ShallowRef<ChangedEntry | null>>;
  /** Waits for a second click, because nobody could take it back. */
  readonly final: ShallowRef<{ person: Id; right: 'none' | null } | null>;
  /** With the right the person has now, which need not be the chosen one. */
  readonly invited: Readonly<ShallowRef<InvitedPerson | null>>;
  /** Until the server has answered. */
  readonly inviting: Readonly<ShallowRef<PersonRef | null>>;
  /** Answers whether it worked. If not, only this change is taken back. */
  save: (
    subject: string,
    apply: (list: AccessList) => AccessList,
    request: () => Promise<void>,
  ) => Promise<boolean>;
  /** `null` takes the entry away, so that what applies without it counts again. */
  setEntry: (person: PersonRef, right: Right | null) => Promise<boolean>;
  /** Says first what cannot be undone. */
  choose: (entry: AccessEntry, right: Right | null) => void;
  setDefault: (right: Right) => void;
  /** Answers with what the person may do now, `null` if it did not work. */
  invite: (person: PersonRef, right: Exclude<Right, 'none'>) => Promise<InvitedPerson | null>;
  showInvited: (now: InvitedPerson) => Promise<void>;
}

/** Changes who has access to a board. Tells afterwards, because links show something of it as well. */
export function useAccessChanges(board: Id, afterChange: () => void): AccessChanges {
  const text = useText();
  const accessList = useAccessList(board, afterChange);
  const { access, take, isSaving } = accessList;
  useSavingNotice(accessList, text('common.saving'));
  const trouble = useAccessProblem();
  const { problem, tell, explain } = trouble;
  const changed = shallowRef<ChangedEntry | null>(null);
  const invited = shallowRef<InvitedPerson | null>(null);
  const startOver = (): void => {
    problem.value = null;
    changed.value = null;
    invited.value = null;
  };
  const save: AccessChanges['save'] = async (subject, apply, request) => {
    startOver();
    try {
      await accessList.change(subject, apply, request);
      return true;
    } catch (error) {
      tell(error);
      return false;
    }
  };

  return {
    access,
    take,
    reload: () => accessList.reload().catch(tell),
    isSaving,
    problem,
    failure: computed(() =>
      access.value === null ? text('share.failed') : explain(problem.value),
    ),
    changed,
    invited,
    save,
    ...useEntries(board, accessList, save, changed),
    setDefault: (memberDefault) => {
      void save(
        everyMember,
        (before) => ({ ...before, memberDefault }),
        () => changeMemberDefault(board, memberDefault),
      );
    },
    ...useInviting(board, accessList, { ...trouble, invited, startOver }),
  };
}

interface InvitingPorts extends AccessProblem {
  readonly invited: ShallowRef<InvitedPerson | null>;
  startOver: () => void;
}

function useInviting(
  board: Id,
  { change }: Pick<SavingList, 'change'>,
  { invited, startOver, tell, failInvitation }: InvitingPorts,
): Pick<AccessChanges, 'inviting' | 'invite' | 'showInvited'> {
  const inviting = shallowRef<PersonRef | null>(null);
  return {
    inviting,
    invite: async (person, right) => {
      startOver();
      inviting.value = person;
      try {
        return await inviteToBoard(board, { person: person.id, right });
      } catch (error) {
        failInvitation(error);
        return null;
      } finally {
        inviting.value = null;
      }
    },
    showInvited: async (now) => {
      startOver();
      invited.value = now;
      const { person, right } = now;
      const withPerson = (before: AccessList): AccessList =>
        right === 'none'
          ? before
          : { ...before, entries: withRight(before.entries, person, right) };
      try {
        // The server knows already, so there is nothing left to send.
        await change(person.id, withPerson, () => Promise.resolve());
      } catch (error) {
        tell(error);
      }
    },
  };
}

type AccessProblem = ReturnType<typeof useAccessProblem>;

function useAccessProblem(): ReturnType<typeof useProblem> & {
  explain: (error: unknown) => string;
  failInvitation: (error: unknown) => void;
} {
  const problemText = useProblemText();
  const invitationProblem = useInvitationProblem();
  /** Only this one is about inviting. The dialog can fail in other ways as well. */
  const failedInvitation = shallowRef<unknown>(null);
  const explain = (error: unknown): string =>
    error === failedInvitation.value ? invitationProblem(error) : problemText(error);
  const problem = useProblem(explain);
  return {
    ...problem,
    explain,
    failInvitation: (error) => {
      failedInvitation.value = error;
      problem.tell(error);
    },
  };
}

function useEntries(
  board: Id,
  { access }: Pick<SavingList, 'access'>,
  save: AccessChanges['save'],
  changed: ShallowRef<ChangedEntry | null>,
): Pick<AccessChanges, 'final' | 'setEntry' | 'choose'> {
  const final = shallowRef<{ person: Id; right: 'none' | null } | null>(null);

  async function setEntry(person: PersonRef, right: Right | null): Promise<boolean> {
    const former = access.value?.entries.find((entry) => entry.person.id === person.id);
    const canUndo = former === undefined || !isFinal(former, right);
    final.value = null;
    const isSaved = await save(
      person.id,
      (before) => ({
        ...before,
        entries:
          right === null
            ? withoutEntry(before.entries, person.id)
            : withRight(before.entries, person, right),
      }),
      () => (right === null ? removeAccess(board, person.id) : giveAccess(board, person.id, right)),
    );
    if (isSaved) changed.value = { person, before: former?.entry ?? null, now: right, canUndo };
    return isSaved;
  }

  return {
    final,
    setEntry,
    choose: (entry, right) => {
      if (isFinal(entry, right)) {
        final.value = { person: entry.person.id, right: right === null ? null : 'none' };
      } else void setEntry(entry.person, right);
    },
  };
}
