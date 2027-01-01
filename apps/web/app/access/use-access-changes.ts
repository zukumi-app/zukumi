import type { Id, Right } from '@zukumi/model';
import type { AccessList, InvitedPerson, LinkRight, PersonRef } from '@zukumi/model/service';
import { useProblem } from '~/notice/use-problem';
import { useSavingNotice } from '~/notice/use-saving-notice';
import {
  entrySeen,
  isFinal,
  leftByLink,
  withoutEntry,
  withRight,
  type AccessEntry,
} from './access';
import { changeEntry, changeMemberDefault } from './routes';
import { useAccessList } from './use-access-list';

/** What every member of the team may do. */
export const everyMember = 'members';

/** The last change with what applied before, to take it back. */
export interface ChangedEntry {
  readonly person: PersonRef;
  readonly before: Right | null;
  /** What the person may do now, which need not be the chosen right. `null` without an entry. */
  readonly now: Right | null;
  /** What a link still allows beyond the choice. */
  readonly byLink: LinkRight | null;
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
  /** Refused if the board belongs to another team by now. */
  setDefault: (right: Right, team: Id) => void;
  /** Clears what the last change has left to read. */
  startOver: () => void;
  showInvited: (now: InvitedPerson) => Promise<void>;
}

/** Changes who has access to a board. Tells afterwards, because links show something of it as well. */
export function useAccessChanges(board: Id, afterChange: () => void): AccessChanges {
  const text = useText();
  const accessList = useAccessList(board, afterChange);
  const { access, take, isSaving } = accessList;
  useSavingNotice(accessList, text('common.saving'));
  const problemText = useProblemText();
  const { problem, tell } = useProblem(problemText);
  const changed = shallowRef<ChangedEntry | null>(null);
  const invited = shallowRef<InvitedPerson | null>(null);
  const startOver = (): void => {
    problem.value = null;
    changed.value = null;
    invited.value = null;
  };
  const reload = (): Promise<void> => accessList.reload().catch(tell);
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
    reload,
    isSaving,
    problem,
    failure: computed(() =>
      access.value === null ? text('share.failed') : problemText(problem.value),
    ),
    changed,
    invited,
    save,
    ...useEntries(board, access, save, changed),
    setDefault: defaultSetter(board, access, save),
    startOver,
    showInvited: invitedShower(accessList, { invited, tell }),
  };
}

function defaultSetter(
  board: Id,
  access: AccessChanges['access'],
  save: AccessChanges['save'],
): AccessChanges['setDefault'] {
  return (memberDefault, team) => {
    const before = access.value?.memberDefault ?? null;
    const seen = { team, ...(before !== null && { before }) };
    void save(
      everyMember,
      (list) => ({ ...list, memberDefault }),
      () => changeMemberDefault(board, memberDefault, seen),
    );
  };
}

interface InvitedPorts {
  readonly invited: ShallowRef<InvitedPerson | null>;
  tell: (error: unknown) => void;
}

function invitedShower(
  { change }: Pick<SavingList, 'change'>,
  { invited, tell }: InvitedPorts,
): AccessChanges['showInvited'] {
  return async (now) => {
    invited.value = now;
    const { person, right } = now;
    const withPerson = (before: AccessList): AccessList =>
      right === 'none' ? before : { ...before, entries: withRight(before.entries, person, right) };
    try {
      // The server knows already, so there is nothing left to send.
      await change(person.id, withPerson, () => Promise.resolve());
    } catch (error) {
      tell(error);
    }
  };
}

function useEntries(
  board: Id,
  access: AccessChanges['access'],
  save: AccessChanges['save'],
  changed: ShallowRef<ChangedEntry | null>,
): Pick<AccessChanges, 'final' | 'setEntry' | 'choose'> {
  const final = shallowRef<{ person: Id; right: 'none' | null } | null>(null);

  async function setEntry(person: PersonRef, right: Right | null): Promise<boolean> {
    const entryNow = (): AccessEntry | undefined =>
      access.value?.entries.find((entry) => entry.person.id === person.id);
    const former = entryNow();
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
      () => changeEntry(board, person.id, right, entrySeen(former?.entry)),
    );
    if (isSaved) {
      const current = entryNow();
      changed.value = {
        person,
        before: former?.entry ?? null,
        now: right === null ? null : (current?.right ?? right),
        byLink: leftByLink(current, right),
        canUndo,
      };
    }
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
