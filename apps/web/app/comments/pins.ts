import type { Pin } from '@zukumi/engine';
import type { Id } from '@zukumi/model';
import type { Thread } from '@zukumi/model/service';
import { currentMe } from '~/session/session';
import type { Opened } from './opened-thread';
import { writtenIn, type ReadUntil } from './threads';
import { isUnread } from './thread-list';
import { newKey } from './use-drafts';

export interface PinPorts {
  readonly threads: Readonly<Ref<ReadonlyMap<Id, Thread> | null>>;
  readonly opened: Readonly<Ref<Opened | null>>;
  readonly openedThread: Readonly<Ref<Thread | null>>;
  readonly readUntil: Readonly<Ref<ReadUntil>>;
  /** While nothing on the board names a person. */
  readonly isIncognito: Readonly<Ref<boolean>>;
  readonly own: Readonly<Ref<Id>>;
  nameOf: (person: Id) => string;
}

/** The threads on the board. What is resolved is out of the way, unless somebody looks at it. */
export function usePins(ports: PinPorts): Readonly<Ref<readonly Pin[]>> {
  const text = useText();
  const { threads, opened, openedThread } = ports;
  const pinOf = usePin(ports);
  return computed(() => {
    const areShown = currentMe.value?.preferences.showComments ?? true;
    const pinned = [...(threads.value?.values() ?? [])]
      .filter(({ id, isResolved }) => !isResolved || id === openedThread.value?.id)
      .flatMap((thread) => pinOf(thread) ?? []);
    // The one in front of the person stays, because its card points at it.
    const known = areShown ? pinned : pinned.filter(({ isOpen }) => isOpen);
    if (opened.value?.type !== 'new') return known;
    const waiting = { sign: '+', isUnread: false, isOpen: true };
    return [
      ...known,
      { id: newKey, anchor: opened.value.anchor, label: text('comments.new'), ...waiting },
    ];
  });
}

function usePin(ports: PinPorts): (thread: Thread) => Pin | null {
  const text = useText();
  const { openedThread, readUntil, isIncognito, own, nameOf } = ports;
  return (thread) => {
    const written = writtenIn(thread);
    const [first] = written;
    if (first === undefined) return null;
    const isNew = isUnread(thread, own.value, readUntil.value);
    const count = written.length;
    const label = isIncognito.value
      ? text('comments.pinUnnamed', { count })
      : text(isNew ? 'comments.pinUnread' : 'comments.pin', { count, name: nameOf(first.author) });
    return {
      id: thread.id,
      anchor: thread.anchor,
      label,
      sign: String(count),
      isUnread: isNew,
      isOpen: thread.id === openedThread.value?.id,
    };
  };
}
