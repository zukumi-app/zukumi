const mark = 'zukumi-start-texts-missing';

export interface StartTextPorts {
  hasTexts: () => boolean;
  /** Some browsers drop whatever still loads once the person goes to another page. */
  isLeaving: () => boolean;
  /** Whether the browser has just started the page again, for whatever reason. */
  wasReloaded: () => boolean;
  readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  reload: () => void;
}

/**
 * Without its first texts the page would show nothing but their keys. Starts it again once, which also
 * finds the files of a newer version. Resolves when the page may go on.
 */
export async function ensureStartTexts(ports: StartTextPorts): Promise<void> {
  const { storage } = ports;
  if (ports.hasTexts()) {
    storage.removeItem(mark);
    return;
  }
  if (ports.isLeaving() || storage.getItem(mark) !== null) return;
  if (!isMarked(storage) && ports.wasReloaded()) return;
  ports.reload();
  await Promise.withResolvers<never>().promise;
}

/** Without room for the mark, only the browser knows whether this is the second attempt. */
function isMarked(storage: StartTextPorts['storage']): boolean {
  try {
    storage.setItem(mark, '');
    return true;
  } catch {
    return false;
  }
}
